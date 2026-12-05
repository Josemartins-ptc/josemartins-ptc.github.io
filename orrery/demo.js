// "Watch a minute": a replica of Orrery with made-up sessions. One session stops for a
// permission, the tray turns amber, a notification arrives, and the tray menu opens it.
(() => {
  const stage = document.getElementById("stage");
  if (!stage) return;

  const rowsEl = document.getElementById("rows");
  const paneEl = document.getElementById("pane");
  const countsEl = document.getElementById("app-counts");
  const tray = document.getElementById("tray");
  const trayCount = document.getElementById("tray-count");
  const toast = document.getElementById("toast");
  const menu = document.getElementById("traymenu");
  const pointer = document.getElementById("pointer");
  const toggle = document.getElementById("demo-toggle");
  const replay = document.getElementById("demo-replay");
  const steps = [...document.querySelectorAll("#demo-steps .chip")];

  const reduced = () => window.noshio && window.noshio.reducedMotion();
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const md = (s) => esc(s).replace(/`([^`]+)`/g, "<code>$1</code>");

  let run = 0;
  let paused = false;
  let started = false;
  let clock = 0; // seconds of the replay, for the "· 12s" durations
  let state;

  const fresh = () => ({
    selected: "weather-api",
    tab: "conversation",
    agentOpen: null,
    fileView: "session",
    sessions: [
      { name: "checkout-web", status: "busy", line: "Reading src/components/CardForm.tsx", since: -2, tabs: [2, 4] },
      { name: "weather-api", status: "busy", line: "Editing src/…/rate_limit.rs", since: -9, agents: 1, tabs: [2, 5] },
      { name: "mobile-app", status: "busy", line: "Run the iOS unit tests (xcod…", since: -134 },
      { name: "infra", status: "busy", line: "Explore agent: Reading …/nat.tf", since: -1 },
      { name: "docs-site", status: "idle", line: "fix the broken links on the pricing page" },
      { name: "notes", status: "ended", line: "summarise this week's meeting notes" },
    ],
    convo: {
      "weather-api": [
        { kind: "you", text: "add rate limiting to the /forecast endpoint, 60 requests a minute per API key", time: "14:02" },
        { kind: "agent", text: "started agent Explore · Find the request middleware · done" },
        { kind: "claude", text: "Rate limiting added: `/forecast` allows 60 requests a minute per key; the 61st gets a `429`.", time: "14:21" },
        { kind: "you", text: "now return a Retry-After header when the limit is hit, and add tests", time: "14:38" },
        { kind: "working" },
      ],
      "checkout-web": [
        { kind: "you", text: "upgrade the payment form to the new card component", time: "14:31" },
        { kind: "agent", text: "started agent Explore · Find every use of CardForm · done" },
        { kind: "claude", text: "Found 3 uses. I'll swap them for `CardInput` and keep the old props working.", time: "14:36" },
        { kind: "you", text: "go ahead, and run the tests when you're done", time: "14:37" },
        { kind: "agent", text: "started agent general-purpose · Update the card tests · done" },
        { kind: "working" },
      ],
    },
  });

  const session = (name) => state.sessions.find((s) => s.name === name);

  // checkout-web's agents and files, for the Agents and Files tabs.
  const AGENTS = [
    {
      kind: "Explore",
      desc: "Find every use of CardForm",
      prompt: "Find every place the payment pages use CardForm. List each file and the props it passes, so we can swap in CardInput without breaking anything.",
      report: "3 uses: `Checkout.tsx` (every prop), `SavedCards.tsx` (`compact` only) and `GiftCard.tsx` (`onSubmit` only). None passes `legacyMask`, so it can go.",
      at: ["14:32", "14:34"],
    },
    {
      kind: "general-purpose",
      desc: "Update the card tests",
      prompt: "Rewrite the CardForm tests for CardInput: keep every case, and add one for an expiry date in the past.",
      report: "Wrote `CardInput.test.tsx`: 12 cases, all passing, including the past expiry date.",
      at: ["14:38", "14:42"],
    },
  ];

  const FILES = [
    { path: "src/components/CardForm.tsx", meta: "4 edits", add: 38, del: 52, tag: "uncommitted", ago: "1 min" },
    { path: "src/components/CardInput.test.tsx", isNew: true, meta: "general-purpose agent · 1 write", add: 64, del: 0, tag: "uncommitted", ago: "5 min" },
    { path: "src/pages/Checkout.tsx", meta: "2 edits", add: 6, del: 9, tag: "uncommitted", ago: "7 min" },
    { path: "package.json", meta: "1 edit", add: 1, del: 0, tag: "committed", ago: "15 min" },
  ];

  // [old line, new line, sign, text]; a null number is a side the line isn't on.
  const SESSION_EDIT = [
    [null, null, "-", "  const [number, setNumber] = useState(\"\");"],
    [null, null, "-", "  const [expiry, setExpiry] = useState(\"\");"],
    [null, null, "+", "  const card = useCardInput();"],
  ];

  const GIT_DIFF = [
    ["hunk", "@@ -12,7 +12,6 @@ export function CardForm"],
    [12, 12, " ", "export function CardForm({ onSubmit, compact }: Props) {"],
    [13, null, "-", "  const [number, setNumber] = useState(\"\");"],
    [14, null, "-", "  const [expiry, setExpiry] = useState(\"\");"],
    [null, 13, "+", "  const card = useCardInput();"],
    [15, 14, " ", "  return ("],
    [16, 15, " ", "    <form onSubmit={card.submit(onSubmit)}>"],
    [17, null, "-", "      <LegacyCardFields number={number} expiry={expiry} />"],
    [null, 16, "+", "      <CardInput {...card} compact={compact} />"],
    [18, 17, " ", "    </form>"],
  ];

  const duration = (secs) => (secs < 60 ? `${secs}s` : `${Math.floor(secs / 60)} min`);

  const order = { waiting: 0, busy: 1, idle: 2, ended: 3 };

  const renderRows = () => {
    const sorted = [...state.sessions].sort((a, b) => order[a.status] - order[b.status]);
    rowsEl.innerHTML = sorted
      .map((s) => {
        const dot = s.status === "ended" ? "hollow" : s.status;
        const sub = s.since !== undefined && s.status === "busy" ? `${s.line} · ${duration(clock - s.since)}` : s.line;
        const amber = s.amber ? " amber" : "";
        const badge = s.agents ? `<span class="badge">${s.agents} agent</span>` : "<span></span>";
        const cls = ["row", s.status, s.name === state.selected ? "selected" : "", s.flash ? "flash" : ""].join(" ");
        return `<div class="${cls}"><i class="dot ${dot}"></i><span class="name">${esc(s.name)}</span>${badge}<span class="sub${amber}">${esc(sub)}</span></div>`;
      })
      .join("");
    state.sessions.forEach((s) => (s.flash = false));
    const busy = state.sessions.filter((s) => s.status === "busy").length;
    const waiting = state.sessions.filter((s) => s.status === "waiting").length;
    countsEl.textContent = `${state.sessions.length} instances · ${busy} busy · ${waiting} waiting`;
    tray.classList.toggle("waiting", waiting > 0);
    trayCount.textContent = waiting > 0 ? String(waiting) : "";
  };

  const conversation = (s, switching) => {
    const items = state.convo[s.name] || [];
    const entries = items
      .map((item) => {
        const enter = item.fresh ? " enter" : "";
        item.fresh = false;
        if (item.kind === "working") return `<div class="entry working${enter}">Claude is working…</div>`;
        if (item.kind === "agent") return `<div class="entry agent${enter}">${esc(item.text)}</div>`;
        const who = item.kind === "you" ? "You" : "Claude";
        return `<div class="entry ${item.kind}${enter}"><div class="bubble"><small>${who}<time>${item.time}</time></small><p>${md(item.text)}</p></div></div>`;
      })
      .join("");
    return `<div class="timeline${switching ? " switching" : ""}">${entries}</div>`;
  };

  const bubble = (label, time, text, you, enter) =>
    `<div class="entry ${you ? "you" : "claude"}${enter ? " enter" : ""}"><div class="bubble"><small>${label}<time>${time}</time></small><p>${md(text)}</p></div></div>`;

  const agents = (switching) => {
    const rows = AGENTS.map(
      (a, i) =>
        `<div class="arow${state.agentOpen === i ? " sel" : ""}" data-agent="${i}"><i class="dot idle"></i><span class="akind">${a.kind}</span><span class="adesc">${esc(a.desc)}</span><span class="astat">done</span></div>`,
    ).join("");
    const a = AGENTS[state.agentOpen];
    const thread = a
      ? `<div class="thread"><div class="sub-head">${a.kind} agent · ${esc(a.desc)}<span class="pill">Copy prompt</span></div>` +
        bubble("Prompt", a.at[0], a.prompt, true, true) +
        bubble("Report", a.at[1], a.report, false, true) +
        `</div>`
      : `<div class="thread empty">Select an agent to see its prompt</div>`;
    return `<div class="tabbody${switching === true ? " switching" : ""}"><div class="box alist">${rows}</div>${thread}</div>`;
  };

  const diffLine = ([a, b, sign, text]) => {
    if (a === "hunk") return `<div class="dl hunk">${esc(b)}</div>`;
    const kind = { "+": "add", "-": "del", " ": "ctx" }[sign];
    const nums = state.fileView === "git" ? `<span class="ln">${a ?? ""}</span><span class="ln">${b ?? ""}</span>` : "";
    return `<div class="dl ${kind}">${nums}<span class="sign">${sign}</span><code>${esc(text)}</code></div>`;
  };

  const files = (switching) => {
    const rows = FILES.map((f, i) => {
      const fresh = f.isNew ? ' <span class="new">new</span>' : "";
      const tag = f.tag === "uncommitted" ? '<span class="tag hot">● uncommitted</span>' : '<span class="tag">committed</span>';
      return `<div class="frow${i === 0 ? " sel" : ""}"><code class="fpath">${esc(f.path)}${fresh}</code><span class="fmeta">${esc(f.meta)}</span><span class="plus">+${f.add}</span><span class="minus">−${f.del}</span>${tag}<span class="fago">${f.ago}</span></div>`;
    }).join("");
    const git = state.fileView === "git";
    const lines = (git ? GIT_DIFF : SESSION_EDIT).map(diffLine).join("");
    const head = git ? "" : '<div class="dl edit-head">Edit 4 of 4 · 14:41 · +1 −2</div>';
    return (
      `<div class="tabbody${switching === true ? " switching" : ""}">` +
      `<div class="box flist">${rows}<div class="ftotal">4 files · +109 −61</div></div>` +
      `<div class="box fdiff"><div class="sub-head"><code>src/components/CardForm.tsx</code>` +
      `<span class="seg"><span class="${git ? "" : "on"}" data-view="session">Session edits</span><span class="${git ? "on" : ""}" data-view="git">Git diff</span></span></div>` +
      `<div class="dlines${switching === "diff" ? " switching" : ""}">${head}${lines}</div></div>` +
      `</div>`
    );
  };

  const renderPane = (switching = false) => {
    const s = session(state.selected);
    const status = s.status === "ended" ? "ended" : s.status;
    const [nAgents, nFiles] = s.tabs || [1, 0];
    const tab = (id, label) => `<span data-tab="${id}" class="${state.tab === id ? "on" : ""}">${label}</span>`;
    const body =
      state.tab === "agents" ? agents(switching) : state.tab === "files" ? files(switching) : conversation(s, switching);
    paneEl.innerHTML =
      `<div class="pane-title">${esc(s.name)} · ~/code/${esc(s.name)} · ${status}</div>` +
      `<div class="pane-tabs">${tab("conversation", "Conversation")}${tab("agents", `Agents · ${nAgents}`)}${tab("files", `Files · ${nFiles}`)}</div>` +
      body;
  };

  const render = () => {
    renderRows();
    renderPane();
  };

  const mark = (index) =>
    steps.forEach((chip, i) => {
      chip.classList.toggle("active", i < index);
      chip.classList.toggle("now", i === index);
    });

  // Waits `ms`, ticking the clock each second (rows re-render) and holding while paused.
  const wait = async (ms, token) => {
    let left = ms;
    let sinceTick = 0;
    while (left > 0) {
      if (token !== run) throw new Error("cancelled");
      const slice = Math.min(left, 50);
      await new Promise((resolve) => setTimeout(resolve, slice));
      if (paused) continue;
      left -= slice;
      sinceTick += slice;
      if (sinceTick >= 1000) {
        sinceTick -= 1000;
        clock += 1;
        renderRows();
      }
    }
    if (token !== run) throw new Error("cancelled");
  };

  // Puts the pointer at a spot inside `el`, in percent of the stage.
  const aim = (el, fx = 0.5, fy = 0.6) => {
    const box = stage.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    pointer.style.left = `${((r.left + r.width * fx - box.left) / box.width) * 100}%`;
    pointer.style.top = `${((r.top + r.height * fy - box.top) / box.height) * 100}%`;
  };

  const click = async (token) => {
    pointer.classList.add("click");
    await wait(140, token);
    pointer.classList.remove("click");
  };

  const press = async (el, token, fx = 0.5, fy = 0.6) => {
    aim(el, fx, fy);
    await wait(850, token);
    await click(token);
  };

  const reset = () => {
    state = fresh();
    clock = 0;
    toast.classList.remove("show");
    menu.classList.remove("open");
    menu.querySelectorAll(".tm-item").forEach((i) => i.classList.remove("hover"));
    tray.classList.remove("pressed");
    pointer.classList.remove("show");
    pointer.style.left = "62%";
    pointer.style.top = "70%";
    render();
  };

  const play = async () => {
    const token = ++run;
    reset();
    try {
      // 1 · Sessions at work
      mark(0);
      await wait(1800, token);
      Object.assign(session("checkout-web"), { line: "Editing src/components/CardForm.tsx", since: clock });
      Object.assign(session("infra"), { line: "Explore agent: Searching for nat_gateway", since: clock });
      renderRows();
      await wait(2200, token);

      // 2 · One needs you
      mark(1);
      Object.assign(session("checkout-web"), {
        status: "waiting",
        line: "Claude needs your permission to use Bash",
        since: undefined,
        flash: true,
      });
      renderRows();
      await wait(2600, token);

      // 3 · Notification
      mark(2);
      toast.classList.add("show");
      await wait(2800, token);

      // 4 · Open from the tray
      mark(3);
      pointer.classList.add("show");
      await wait(300, token);
      aim(tray, 0.3, 0.7);
      await wait(900, token);
      await click(token);
      tray.classList.add("pressed");
      menu.classList.add("open");
      await wait(500, token);
      const item = menu.querySelector('[data-item="0"]');
      aim(item, 0.35, 0.7);
      await wait(800, token);
      item.classList.add("hover");
      await wait(600, token);
      await click(token);
      menu.classList.remove("open");
      tray.classList.remove("pressed");
      toast.classList.remove("show");
      item.classList.remove("hover");
      state.selected = "checkout-web";
      renderRows();
      renderPane(true);
      await wait(400, token);
      pointer.classList.remove("show");
      await wait(1800, token);

      // 5 · Back to work: you allow it in the terminal, Claude finishes the turn.
      mark(4);
      Object.assign(session("checkout-web"), { status: "busy", line: "Run the test suite (npm)", since: clock });
      renderRows();
      await wait(3200, token);
      const convo = state.convo["checkout-web"];
      convo.pop();
      convo.push({
        kind: "claude",
        text: "Done: the payment form uses `CardInput` now, and all 48 tests pass.",
        time: "14:47",
        fresh: true,
      });
      Object.assign(session("checkout-web"), { status: "idle", line: "go ahead, and run the tests when you're done", since: undefined });
      render();
      await wait(2600, token);

      // 6 · Agents: what each agent was asked, and what it reported.
      mark(5);
      pointer.classList.add("show");
      await wait(300, token);
      await press(paneEl.querySelector('[data-tab="agents"]'), token);
      state.tab = "agents";
      renderPane(true);
      await wait(700, token);
      await press(paneEl.querySelector('[data-agent="0"]'), token, 0.3);
      state.agentOpen = 0;
      renderPane();
      await wait(3800, token);
      await press(paneEl.querySelector('[data-agent="1"]'), token, 0.3);
      state.agentOpen = 1;
      renderPane();
      await wait(3000, token);

      // 7 · Files: what changed, edit by edit, then as git sees it.
      mark(6);
      await press(paneEl.querySelector('[data-tab="files"]'), token);
      state.tab = "files";
      renderPane(true);
      await wait(3000, token);
      await press(paneEl.querySelector('[data-view="git"]'), token);
      state.fileView = "git";
      renderPane("diff");
      await wait(600, token);
      pointer.classList.remove("show");
      await wait(4600, token);
      mark(7);
      await wait(1200, token);
      play();
    } catch {
      /* cancelled by Replay */
    }
  };

  // Reduced motion: one still frame, a session waiting with its notification.
  const still = () => {
    reset();
    Object.assign(session("checkout-web"), { status: "waiting", line: "Claude needs your permission to use Bash", since: undefined });
    render();
    toast.classList.add("show");
    mark(2);
  };

  toggle.addEventListener("click", () => {
    paused = !paused;
    toggle.textContent = paused ? "Play" : "Pause";
    stage.classList.toggle("paused", paused);
  });

  replay.addEventListener("click", () => {
    paused = false;
    toggle.textContent = "Pause";
    started = true;
    play();
  });

  if (reduced() || !("IntersectionObserver" in window)) {
    still();
    return;
  }

  reset();
  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting && !started) {
          started = true;
          play();
        }
        // Off screen, the replay holds still.
        if (started && !entry.isIntersecting && !paused && toggle.textContent === "Pause") {
          paused = true;
          stage.dataset.autoPaused = "1";
        } else if (entry.isIntersecting && stage.dataset.autoPaused) {
          paused = false;
          delete stage.dataset.autoPaused;
        }
      });
    },
    { threshold: 0.35 },
  );
  io.observe(stage);
})();
