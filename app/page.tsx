"use client";
import { useEffect, useRef, useState } from "react";
import {
  LayoutGrid,
  Monitor,
  Layers,
  SlidersHorizontal,
  BookOpen,
  Plus,
  Search,
  ChevronRight,
  ChevronDown,
  X,
  Check,
  Copy,
  Download,
  ExternalLink,
  RefreshCw,
  Play,
  Square,
  MoreHorizontal,
  Terminal,
  Globe,
  Menu,
  CheckCircle2,
  Clock3,
  AlertCircle,
  Folder,
  Command,
  Activity,
  LogIn,
  Pause,
  Trash2,
  Link2,
  FileText,
} from "lucide-react";
import { demoWorkspace, profileDefault } from "../lib/demo";
type Data = ReturnType<typeof demoWorkspace>;
type Task = Data["tasks"][number];
const active = ["preparing", "building", "verifying", "cancel_requested"];
const finalStates = ["completed", "failed", "cancelled", "interrupted"];
const repo = "https://github.com/Jameslovecs/build-desk";
export default function Home() {
  const [lang, setLang] = useState("en"),
    [view, setView] = useState("builds"),
    [user, setUser] = useState<any>(null),
    [loaded, setLoaded] = useState(false),
    [demo, setDemo] = useState(true),
    [data, setData] = useState<Data>(demoWorkspace),
    [filter, setFilter] = useState("all"),
    [search, setSearch] = useState(""),
    [selected, setSelected] = useState<string | null>(null),
    [events, setEvents] = useState<any[]>([]),
    [modal, setModal] = useState<"build" | "machine" | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [toast, setToast] = useState(""),
    [machineKey, setMachineKey] = useState(""),
    [machineName, setMachineName] = useState(""),
    [profile, setProfile] = useState(profileDefault),
    [menu, setMenu] = useState(false),
    [lastSync, setLastSync] = useState<number | null>(null),
    [notify, setNotify] = useState(false),
    [form, setForm] = useState({
      title: "",
      brief: "",
      acceptance: "",
      target: "",
      mode: "codex",
    }),
    [followup, setFollowup] = useState("");
  const t = (en: string, zh: string) => (lang === "zh" ? zh : en);
  const previous = useRef<Record<string, string>>({}),
    submitKey = useRef("");
  const task = data.tasks.find((x) => x.id === selected);
  const status = (s: string) =>
    ({
      draft: t("Draft", "草稿"),
      queued: t("Queued", "排队中"),
      preparing: t("Preparing", "准备中"),
      building: t("Building", "构建中"),
      verifying: t("Verifying", "验证中"),
      completed: t("Completed", "已完成"),
      failed: t("Failed", "失败"),
      cancel_requested: t("Stopping", "停止中"),
      cancelled: t("Cancelled", "已取消"),
      interrupted: t("Interrupted", "已中断"),
      online: t("Online", "在线"),
      offline: t("Offline", "离线"),
      not_connected: t("Not connected", "未连接"),
      paused: t("Paused", "已暂停"),
      revoked: t("Revoked", "已撤销"),
      running: t("Running", "运行中"),
      idle: t("Idle", "空闲"),
      unknown: t("Unknown", "未知"),
      recent: t("Recent activity", "近期活动"),
    })[s] || s;
  const ago = (stamp: any) => {
    if (!stamp) return t("Never connected", "从未连接");
    const n = Math.max(
      0,
      Math.floor(
        (Date.now() - (typeof stamp === "number" ? stamp : Date.parse(stamp))) /
          60000,
      ),
    );
    return n < 1
      ? t("Just now", "刚刚")
      : n < 60
        ? `${n}${t("m ago", " 分钟前")}`
        : n < 1440
          ? `${Math.floor(n / 60)}${t("h ago", " 小时前")}`
          : new Date(stamp).toLocaleDateString(
              lang === "zh" ? "zh-CN" : "en-US",
              { month: "short", day: "numeric" },
            );
  };
  const machine = (id: any) =>
    data.machines.find((x) => x.id === id)?.name || t("Automatic", "自动选择");
  async function api(path: string, options: any = {}) {
    const res = await fetch(`/api/${path}`, {
      ...options,
      headers: { "Content-Type": "application/json", ...options.headers },
    });
    const d: any = await res.json();
    if (!res.ok) throw Error(d.error || "Request failed");
    return d;
  }
  async function refresh() {
    const d = await api("workspace");
    setData(d);
    setLastSync(Date.now());
    return d;
  }
  useEffect(() => {
    setLang(localStorage.getItem("build-desk-language") || "en");
    const saved = localStorage.getItem("build-desk-demo-v1");
    if (saved)
      try {
        setData(JSON.parse(saved));
      } catch {}
    api("me")
      .then(async (d) => {
        setUser(d.user);
        if (d.user) {
          setData({ profile: profileDefault, machines: [], tasks: [] });
          setDemo(false);
          const w = await refresh();
          setProfile(w.profile);
        }
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoaded(true));
  }, []);
  useEffect(() => {
    if (loaded && demo)
      localStorage.setItem("build-desk-demo-v1", JSON.stringify(data));
  }, [data, demo, loaded]);
  useEffect(() => {
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
    localStorage.setItem("build-desk-language", lang);
  }, [lang]);
  useEffect(() => {
    if (demo || !user) return;
    const timer = setInterval(() => {
      if (!document.hidden) refresh().catch((e) => setError(e.message));
    }, 5000);
    return () => clearInterval(timer);
  }, [demo, user]);
  useEffect(() => {
    if (!selected || demo) {
      setEvents([]);
      return;
    }
    let live = true;
    const load = () =>
      api(`tasks/${selected}`)
        .then((d) => {
          if (live) setEvents(d.events.reverse());
        })
        .catch((e) => {
          if (live) setError(e.message);
        });
    load();
    const timer = setInterval(load, 5000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [selected, demo]);
  useEffect(() => {
    for (const item of data.tasks) {
      if (
        notify &&
        previous.current[item.id] &&
        previous.current[item.id] !== item.status &&
        finalStates.includes(item.status) &&
        "Notification" in window &&
        Notification.permission === "granted"
      )
        new Notification(`Build Desk · ${item.title}`, {
          body: status(item.status),
        });
      previous.current[item.id] = item.status;
    }
  }, [data.tasks, notify]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 4000);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setModal(null);
        setSelected(null);
        setMenu(false);
        setMachineKey("");
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        document.getElementById("build-search")?.focus();
      }
    };
    window.addEventListener("keydown", fn);
    return () => window.removeEventListener("keydown", fn);
  }, []);
  async function act(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setToast(t("Copied to clipboard", "已复制"));
    } catch {
      setError(
        t(
          "Clipboard unavailable. Select and copy the text.",
          "剪贴板不可用，请手动复制。",
        ),
      );
    }
  }
  function download(value: any, name: string) {
    const blob = new Blob([JSON.stringify(value, null, 2)], {
        type: "application/json",
      }),
      url = URL.createObjectURL(blob),
      a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function newBuild(mode = "codex") {
    setForm({ title: "", brief: "", acceptance: "", target: "", mode });
    submitKey.current = crypto.randomUUID();
    setModal("build");
    setError("");
  }
  async function submit(draft = false) {
    await act(async () => {
      if (!form.title.trim() || !form.brief.trim())
        throw Error(t("Add a title and a brief first.", "请填写标题和需求。"));
      if (demo) {
        const item: any = {
          ...form,
          id: crypto.randomUUID(),
          target: form.target || null,
          machine_id: form.target || "demo-mac",
          status: draft ? "draft" : "queued",
          created_at: Date.now(),
          updated_at: Date.now(),
          profile: data.profile,
          result: "",
          has_artifact: false,
        };
        setData((d) => ({ ...d, tasks: [item, ...d.tasks] }));
        setSelected(item.id);
        if (!draft) simulate(item.id);
      } else {
        const item = await api("tasks", {
          method: "POST",
          body: JSON.stringify({
            ...form,
            draft,
            request_key: submitKey.current,
          }),
        });
        setSelected(item.id);
        await refresh();
      }
      setModal(null);
      setToast(
        draft
          ? t("Idea saved", "想法已保存")
          : t("Build queued", "任务已加入队列"),
      );
    });
  }
  function simulate(id: string) {
    ["preparing", "building", "verifying", "completed"].forEach((s, i) =>
      setTimeout(
        () =>
          setData((d) => ({
            ...d,
            tasks: d.tasks.map((x) =>
              x.id === id &&
              !["cancelled", "cancel_requested"].includes(x.status)
                ? {
                    ...x,
                    status: s,
                    updated_at: Date.now(),
                    result:
                      s === "completed"
                        ? "Demo complete. This simulated run shows the workflow. Sign in and connect a machine to build real projects."
                        : x.result,
                  }
                : x,
            ),
          })),
        (i + 1) * 1600,
      ),
    );
  }
  async function taskAction(action: string) {
    if (!task) return;
    await act(async () => {
      if (demo) {
        if (action === "delete") {
          setData((d) => ({
            ...d,
            tasks: d.tasks.filter((x) => x.id !== task.id),
          }));
          setSelected(null);
          return;
        }
        if (action === "retry" || action === "followup") {
          const item = {
            ...task,
            id: crypto.randomUUID(),
            title:
              action === "followup" ? `Follow-up: ${task.title}` : task.title,
            status: "queued",
            created_at: Date.now(),
            updated_at: Date.now(),
          };
          setData((d) => ({ ...d, tasks: [item, ...d.tasks] }));
          setSelected(item.id);
          simulate(item.id);
        } else {
          const next = action === "cancel" ? "cancelled" : "queued";
          setData((d) => ({
            ...d,
            tasks: d.tasks.map((x) =>
              x.id === task.id ? { ...x, status: next } : x,
            ),
          }));
          if (next === "queued") simulate(task.id);
        }
      } else {
        await api(
          `tasks/${task.id}${action === "delete" ? "" : `/${action}`}`,
          {
            method: action === "delete" ? "DELETE" : "POST",
            body:
              action === "delete"
                ? undefined
                : JSON.stringify({
                    request_key: crypto.randomUUID(),
                    message: followup,
                  }),
          },
        );
        await refresh();
        if (action === "delete") setSelected(null);
      }
      setFollowup("");
    });
  }
  async function addMachine() {
    await act(async () => {
      if (!machineName.trim())
        throw Error(t("Give this machine a name.", "请给机器命名。"));
      if (demo) {
        setToast(
          t("Sign in to connect a real machine.", "登录后可连接真实机器。"),
        );
        return;
      }
      const d = await api("machines", {
        method: "POST",
        body: JSON.stringify({ name: machineName }),
      });
      setMachineKey(d.token);
      await refresh();
    });
  }
  async function machineAction(m: any, revoke = false) {
    if (
      revoke &&
      !window.confirm(
        t(
          `Revoke ${m.name}? Its runner key will stop working and active work will be asked to stop.`,
          `撤销 ${m.name}？连接密钥将失效，活动任务将请求停止。`,
        ),
      )
    )
      return;
    await act(async () => {
      if (demo)
        setData((d) => ({
          ...d,
          machines: d.machines.map((x) =>
            x.id === m.id
              ? {
                  ...x,
                  enabled: !x.enabled ? 1 : 0,
                  state: revoke ? "revoked" : x.enabled ? "paused" : "online",
                }
              : x,
          ),
        }));
      else {
        await api(`machines/${m.id}`, {
          method: "PATCH",
          body: JSON.stringify(
            revoke ? { revoke: true } : { enabled: !m.enabled },
          ),
        });
        await refresh();
      }
    });
  }
  async function saveProfile() {
    await act(async () => {
      if (demo)
        setData((d) => ({
          ...d,
          profile: { ...profile, version: d.profile.version + 1 },
        }));
      else {
        const p = await api("profile", {
          method: "PUT",
          body: JSON.stringify(profile),
        });
        setProfile(p);
        await refresh();
      }
      setToast(
        t(
          "Build profile saved. Future builds will use this version.",
          "工作流已保存，未来任务将使用此版本。",
        ),
      );
    });
  }
  const nav = [
    { id: "builds", icon: LayoutGrid, en: "Builds", zh: "构建任务" },
    { id: "machines", icon: Monitor, en: "Machines", zh: "机器" },
    { id: "agents", icon: Layers, en: "Agents", zh: "Agents" },
    {
      id: "profile",
      icon: SlidersHorizontal,
      en: "Build profile",
      zh: "构建工作流",
    },
    { id: "guide", icon: BookOpen, en: "Getting started", zh: "使用指南" },
  ];
  const filtered = data.tasks.filter(
    (x) =>
      (filter === "all" ||
        (filter === "active" &&
          (active.includes(x.status) || x.status === "queued")) ||
        (filter === "draft" && x.status === "draft") ||
        (filter === "completed" && x.status === "completed") ||
        (filter === "attention" &&
          ["failed", "interrupted"].includes(x.status))) &&
      `${x.title} ${x.brief}`.toLowerCase().includes(search.toLowerCase()),
  );
  const online = data.machines.filter((x) => x.state === "online").length,
    working = data.tasks.filter((x) => active.includes(x.status)).length,
    attention = data.tasks.filter((x) =>
      ["failed", "interrupted"].includes(x.status),
    ).length;
  function Badge({ value }: { value: string }) {
    return (
      <span className={`badge ${value}`}>
        <span className="status-mark" />
        {status(value)}
      </span>
    );
  }
  function Empty({
    title,
    desc,
    action,
    label,
  }: {
    title: string;
    desc: string;
    action?: () => void;
    label?: string;
  }) {
    return (
      <div className="empty">
        <Folder size={30} strokeWidth={1.3} />
        <h3>{title}</h3>
        <p>{desc}</p>
        {action && (
          <button className="primary" onClick={action}>
            {label}
          </button>
        )}
      </div>
    );
  }
  if (!loaded)
    return (
      <div className="loading-screen" role="status">
        <div className="brand">
          <span className="brand-mark">
            <span />
            <span />
            <span />
          </span>
          Build Desk
        </div>
        <p>{t("Opening your workspace…", "正在打开工作区…")}</p>
      </div>
    );
  return (
    <div className="app-shell">
      <aside
        inert={!!modal || !!selected}
        className={`sidebar ${menu ? "open" : ""}`}
      >
        <a className="brand" href="/" aria-label="Build Desk home">
          <span className="brand-mark">
            <span />
            <span />
            <span />
          </span>
          Build Desk
        </a>
        <div className="workspace-label">
          <span className="avatar">
            {demo ? "S" : (user?.name || user?.email || "Y")[0].toUpperCase()}
          </span>
          <div>
            {demo
              ? t("Sample workspace", "示例工作区")
              : t("My workspace", "我的工作区")}
            <small>
              {demo
                ? t("Explore before connecting", "连接前先体验")
                : user?.email}
            </small>
          </div>
        </div>
        <nav>
          {nav.map((n) => (
            <button
              key={n.id}
              className={view === n.id ? "selected" : ""}
              onClick={() => {
                setView(n.id);
                setMenu(false);
                if (n.id === "profile") setProfile(data.profile);
              }}
            >
              <n.icon size={18} strokeWidth={1.7} />
              {t(n.en, n.zh)}
              {n.id === "builds" && working > 0 && (
                <span className="nav-count">{working}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-note">
          <span className="tiny-label">
            {t("YOUR WORK, YOUR MACHINES", "你的工作，你的机器")}
          </span>
          <p>
            {t(
              "Keep the idea here. Let your machines do the building.",
              "在这里记录想法，让机器负责构建。",
            )}
          </p>
          <button
            className="text-button"
            onClick={() => {
              setView("guide");
              setMenu(false);
            }}
          >
            {t("Connect with Dot", "连接 Dot")}
            <Link2 size={14} />
          </button>
        </div>
        <div className="sidebar-bottom">
          <a href={repo} target="_blank" rel="noreferrer">
            <ExternalLink size={15} />
            {t("Source & documentation", "源码和文档")}
          </a>
          <button onClick={() => setLang(lang === "en" ? "zh" : "en")}>
            <Globe size={15} />
            {lang === "en" ? "中文 / English" : "English / 中文"}
          </button>
          <div className="sidebar-status">
            <span className={`connection-dot ${demo ? "demo" : ""}`} />
            {demo
              ? t("Demo · stored in this browser", "演示 · 仅保存在此浏览器")
              : lastSync
                ? t("Workspace connected", "工作区已连接")
                : t("Connecting…", "连接中…")}
          </div>
        </div>
      </aside>
      <main inert={!!modal || !!selected} className="main">
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="icon-button mobile-menu"
              aria-label="Open navigation"
              onClick={() => setMenu(!menu)}
            >
              <Menu size={20} />
            </button>
            <span>{t("Workspace", "工作区")}</span>
            <ChevronRight size={14} />
            <strong>
              {t(
                nav.find((n) => n.id === view)!.en,
                nav.find((n) => n.id === view)!.zh,
              )}
            </strong>
          </div>
          <div className="top-actions">
            {!demo && (
              <button
                className="icon-button"
                title={t("Refresh", "刷新")}
                onClick={() =>
                  act(async () => {
                    await refresh();
                  })
                }
              >
                <RefreshCw size={16} />
              </button>
            )}
            {user ? (
              <>
                <button
                  className="small-button"
                  onClick={() => {
                    setDemo(!demo);
                    if (!demo) {
                      setData(demoWorkspace());
                      setProfile(profileDefault);
                    } else {
                      setData({
                        profile: profileDefault,
                        machines: [],
                        tasks: [],
                      });
                      refresh().catch((e) => setError(e.message));
                    }
                    setSelected(null);
                  }}
                >
                  {demo
                    ? t("My workspace", "我的工作区")
                    : t("Explore demo", "体验演示")}
                </button>
                <a
                  className="subtle-link"
                  href="/signout-with-chatgpt?return_to=/"
                  target="_top"
                >
                  {t("Sign out", "退出")}
                </a>
              </>
            ) : (
              <a
                className="small-button"
                href="/signin-with-chatgpt?return_to=/"
                target="_top"
              >
                <LogIn size={14} />
                {t("Sign in", "登录")}
              </a>
            )}
          </div>
        </header>
        {demo && (
          <div className="demo-banner">
            <span>
              <span className="demo-tag">{t("DEMO", "演示")}</span>
              {t(
                "A sample workspace. No real agents or machines are running here.",
                "示例工作区，这里没有运行中的真实 agent 或机器。",
              )}
            </span>
            <a href="/signin-with-chatgpt?return_to=/" target="_top">
              {t("Use your own machines", "连接自己的机器")}
            </a>
          </div>
        )}
        {error && (
          <div className="error-banner" role="alert">
            <AlertCircle size={18} />
            <span>{error}</span>
            <button
              className="icon-button"
              aria-label="Dismiss error"
              onClick={() => setError("")}
            >
              <X size={16} />
            </button>
          </div>
        )}
        <div className="content">
          {view === "builds" && (
            <>
              <div className="page-heading">
                <div>
                  <div className="eyebrow">
                    {t("YOUR WORKSPACE", "你的工作区")}
                  </div>
                  <h1>{t("What are you working on?", "今天想做些什么？")}</h1>
                  <p>
                    {t(
                      "Turn an idea into a build, and pick up right where you left off.",
                      "把想法变成产品，随时回来继续。",
                    )}
                  </p>
                </div>
                <button className="primary" onClick={() => newBuild()}>
                  <Plus size={17} />
                  {t("New build", "新建构建")}
                </button>
              </div>
              <div className="summary-line">
                <span>
                  <Monitor size={16} />
                  <strong>{online}</strong>
                  {t("machines online", "台机器在线")}
                </span>
                <span>
                  <Activity size={16} />
                  <strong>{working}</strong>
                  {t("builds in progress", "个构建进行中")}
                </span>
                <span className={attention ? "attention-text" : ""}>
                  <AlertCircle size={16} />
                  <strong>{attention}</strong>
                  {t("need attention", "个需要关注")}
                </span>
                <span className="summary-end">
                  {demo
                    ? t("Sample data", "示例数据")
                    : lastSync
                      ? `${t("Updated", "更新于")} ${ago(lastSync)}`
                      : t("Loading…", "加载中…")}
                </span>
              </div>
              {!demo &&
                data.machines.filter((x) => x.state !== "revoked").length ===
                  0 && (
                  <div className="onboarding">
                    <span className="onboarding-icon">
                      <Monitor size={24} />
                    </span>
                    <div>
                      <h3>
                        {t(
                          "Give your ideas a place to run.",
                          "给想法找一台执行机器。",
                        )}
                      </h3>
                      <p>
                        {t(
                          "Connect a Mac, a Windows computer with WSL, or a cloud machine. Start with a free connection check.",
                          "连接 Mac、Windows WSL 或云端机器，先运行免费的连接检查。",
                        )}
                      </p>
                    </div>
                    <button
                      className="secondary"
                      onClick={() => {
                        setModal("machine");
                        setMachineName("");
                        setMachineKey("");
                      }}
                    >
                      {t("Connect a machine", "连接机器")}
                    </button>
                  </div>
                )}
              <div className="section-toolbar">
                <div className="tabs">
                  {[
                    ["all", "All builds", "全部"],
                    ["active", "In progress", "进行中"],
                    ["draft", "Ideas", "想法"],
                    ["completed", "Completed", "已完成"],
                    ["attention", "Needs attention", "需关注"],
                  ].map(([v, en, zh]) => (
                    <button
                      key={v}
                      className={filter === v ? "active" : ""}
                      onClick={() => setFilter(v)}
                    >
                      {t(en, zh)}
                    </button>
                  ))}
                </div>
                <label className="search">
                  <Search size={16} />
                  <input
                    id="build-search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={t("Find a build…", "搜索构建…")}
                    aria-label={t("Search builds", "搜索构建")}
                  />
                  <kbd>⌘ K</kbd>
                </label>
              </div>
              <div className="build-list">
                <div className="list-labels">
                  <span>{t("PROJECT", "项目")}</span>
                  <span>{t("STATUS", "状态")}</span>
                  <span>{t("MACHINE", "机器")}</span>
                  <span>{t("UPDATED", "更新时间")}</span>
                  <span />
                </div>
                {filtered.map((item) => (
                  <button
                    className="build-row"
                    key={item.id}
                    onClick={() => setSelected(item.id)}
                  >
                    <div className="project-cell">
                      <span className={`project-symbol ${item.status}`}>
                        <Folder size={19} strokeWidth={1.6} />
                      </span>
                      <div>
                        <strong>{item.title}</strong>
                        <small>
                          {item.mode === "probe"
                            ? t(
                                "Connection check · no model usage",
                                "连接检查 · 不调用模型",
                              )
                            : `${item.profile.name} · v${item.profile.version}`}
                        </small>
                      </div>
                    </div>
                    <Badge value={item.status} />
                    <span className="machine-cell">
                      <Monitor size={14} />
                      {machine(item.machine_id || item.target)}
                    </span>
                    <span className="date-cell">{ago(item.updated_at)}</span>
                    <ChevronRight size={16} className="row-chevron" />
                  </button>
                ))}
                {filtered.length === 0 && (
                  <Empty
                    title={
                      search
                        ? t("No matching builds", "没有匹配的构建")
                        : t(
                            "Room for your next idea.",
                            "留给下一个想法的空间。",
                          )
                    }
                    desc={t(
                      "Start a build or save a draft to come back to later.",
                      "启动一个构建，或先保存草稿。",
                    )}
                    action={() => newBuild()}
                    label={t("Create a build", "创建构建")}
                  />
                )}
              </div>
              <div className="bottom-grid">
                <div className="start-note">
                  <span className="note-icon">
                    <Command size={21} />
                  </span>
                  <div>
                    <h3>
                      {t("Start from a conversation.", "从一次聊天开始。")}
                    </h3>
                    <p>
                      {t(
                        "Ask Dot to check your machines, start a build, or catch you up on progress.",
                        "让 Dot 查看机器、启动构建，或汇报最新进度。",
                      )}
                    </p>
                    <button
                      className="text-button"
                      onClick={() => setView("guide")}
                    >
                      {t("Set up the Dot connection", "设置 Dot 连接")}
                      <Link2 size={14} />
                    </button>
                  </div>
                </div>
                <div className="start-note">
                  <span className="note-icon">
                    <SlidersHorizontal size={21} />
                  </span>
                  <div>
                    <h3>{t("Build it your way.", "按你的方式构建。")}</h3>
                    <p>
                      {t(
                        "Keep your design preferences, checks, and delivery standards in one reusable profile.",
                        "把设计偏好、验证和交付标准保存在可复用的工作流里。",
                      )}
                    </p>
                    <button
                      className="text-button"
                      onClick={() => {
                        setProfile(data.profile);
                        setView("profile");
                      }}
                    >
                      {t("Edit build profile", "编辑工作流")}
                      <SlidersHorizontal size={14} />
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}
          {view === "machines" && (
            <>
              <div className="page-heading">
                <div>
                  <h1>{t("Your machines", "你的机器")}</h1>
                  <p>
                    {t(
                      "One workspace. Wherever your work runs.",
                      "一个工作区，连接每一处执行环境。",
                    )}
                  </p>
                </div>
                <button
                  className="primary"
                  onClick={() => {
                    setMachineName("");
                    setMachineKey("");
                    setModal("machine");
                  }}
                >
                  <Plus size={17} />
                  {t("Connect a machine", "连接机器")}
                </button>
              </div>
              <div className="info-strip">
                <Monitor size={17} />
                {t(
                  "Machines connect outbound over HTTPS. Keys stay on the machine. New builds use an available, compatible runner.",
                  "机器通过 HTTPS 主动连接，密钥保留在本机，新构建会分配给可用且兼容的 runner。",
                )}
              </div>
              <div className="machine-grid">
                {data.machines.map((m) => (
                  <article className="machine-card" key={m.id}>
                    <div className="machine-card-head">
                      <span className="machine-icon">
                        <Monitor size={25} strokeWidth={1.4} />
                      </span>
                      <Badge value={m.state} />
                    </div>
                    <h3>{m.name}</h3>
                    <p>
                      {m.platform === "darwin"
                        ? "macOS"
                        : m.platform === "linux"
                          ? "Linux / WSL"
                          : m.platform === "win32"
                            ? "Windows"
                            : t("Awaiting connection", "等待连接")}
                    </p>
                    <dl>
                      <div>
                        <dt>{t("Last seen", "最近在线")}</dt>
                        <dd>{ago(m.last_seen)}</dd>
                      </div>
                      <div>
                        <dt>{t("Can run", "可执行")}</dt>
                        <dd>
                          {m.capabilities?.length
                            ? m.capabilities.join(" · ")
                            : t("Not reported yet", "尚未上报")}
                        </dd>
                      </div>
                      <div>
                        <dt>{t("Workspace", "工作目录")}</dt>
                        <dd title={m.details?.workspace}>
                          {m.details?.workspace || "—"}
                        </dd>
                      </div>
                      <div>
                        <dt>{t("Active builds", "进行中")}</dt>
                        <dd>
                          {
                            data.tasks.filter(
                              (x) =>
                                x.machine_id === m.id &&
                                active.includes(x.status),
                            ).length
                          }
                        </dd>
                      </div>
                    </dl>
                    {m.state !== "revoked" && (
                      <div className="card-actions">
                        <button
                          className="small-button"
                          disabled={busy}
                          onClick={() => machineAction(m)}
                        >
                          {m.enabled ? <Pause size={14} /> : <Play size={14} />}{" "}
                          {m.enabled
                            ? t("Pause new builds", "暂停领取任务")
                            : t("Accept builds", "接收任务")}
                        </button>
                        <button
                          className="icon-button danger"
                          title={t("Revoke runner key", "撤销连接密钥")}
                          onClick={() => machineAction(m, true)}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    )}
                  </article>
                ))}
              </div>
              {data.machines.length === 0 && (
                <Empty
                  title={t("No machines connected yet", "尚未连接机器")}
                  desc={t(
                    "The setup takes a name, a runner key, and one command.",
                    "输入名称、生成密钥，再运行一条命令即可。",
                  )}
                  action={() => {
                    setModal("machine");
                    setMachineKey("");
                  }}
                  label={t("Connect your first machine", "连接第一台机器")}
                />
              )}
              <div className="footnote">
                {t(
                  "Offline means no heartbeat in 90 seconds. Pausing stops new claims; it does not stop work already running. Revoking a key prevents further access.",
                  "超过 90 秒未收到心跳显示离线。暂停仅阻止领取新任务，不停止正在执行的工作。撤销密钥将阻止后续访问。",
                )}
              </div>
            </>
          )}
          {view === "agents" && (
            <>
              <div className="page-heading">
                <div>
                  <h1>{t("Agents at work", "Agent 动态")}</h1>
                  <p>
                    {t(
                      "Managed builds and observed sessions, with a clear source for every status.",
                      "查看托管构建和已发现会话，每个状态都有来源。",
                    )}
                  </p>
                </div>
              </div>
              <h2 className="section-title">
                {t("Managed by Build Desk", "由 Build Desk 管理")}
              </h2>
              <div className="agent-list">
                {data.tasks
                  .filter(
                    (x) => active.includes(x.status) || x.status === "queued",
                  )
                  .map((x) => (
                    <button
                      key={x.id}
                      className="agent-row"
                      onClick={() => setSelected(x.id)}
                    >
                      <Terminal size={20} />
                      <div>
                        <strong>{x.title}</strong>
                        <small>
                          {machine(x.machine_id || x.target)} ·{" "}
                          {x.mode === "probe"
                            ? t("Connection check", "连接检查")
                            : "Codex"}
                        </small>
                      </div>
                      <Badge value={x.status} />
                      <ChevronRight size={16} />
                    </button>
                  ))}
                {!data.tasks.some(
                  (x) => active.includes(x.status) || x.status === "queued",
                ) && (
                  <p className="quiet-padding">
                    {t(
                      "No builds are running or queued.",
                      "没有正在执行或排队的构建。",
                    )}
                  </p>
                )}
              </div>
              <h2 className="section-title spaced">
                {t("Observed on your machines", "机器上已发现的会话")}
                <span>{t("Read only", "只读")}</span>
              </h2>
              <p className="section-description">
                {t(
                  "Opt in with --observe on your runner. Codex and Claude session titles and status are synced to your private workspace. Existing sessions stay under their original app’s control.",
                  "在 runner 上启用 --observe 后，Codex 和 Claude 会话标题与状态会同步到私有工作区。已有会话仍由原应用控制。",
                )}
              </p>
              <div className="agent-list">
                {data.machines.flatMap((m) =>
                  (m.observed || []).map((s) => (
                    <div className="agent-row" key={`${m.id}-${s.id}`}>
                      <Layers size={19} />
                      <div>
                        <strong>{s.title || s.id}</strong>
                        <small>
                          {m.name} · {s.runtime} · {ago(s.lastActivity)}
                        </small>
                      </div>
                      <Badge
                        value={m.state === "offline" ? "unknown" : s.status}
                      />
                    </div>
                  )),
                )}
                {!data.machines.some((m) => m.observed?.length > 0) && (
                  <p className="quiet-padding">
                    {t(
                      "No observed sessions. Enable observation on a Mac or Linux / WSL runner.",
                      "尚无已发现的会话。在 Mac 或 Linux / WSL runner 上开启观察功能。",
                    )}
                  </p>
                )}
              </div>
              <p className="footnote">
                {t(
                  "“Recent activity” is an inference. “Unknown” means the evidence is incomplete. A running process alone is not counted as an active agent. Up to 100 sessions per machine are shown.",
                  "“近期活动”是推断，“未知”表示证据不完整。单纯存在进程不会被算作活动 agent。每台机器最多显示 100 个会话。",
                )}
              </p>
            </>
          )}
          {view === "profile" && (
            <>
              <div className="page-heading">
                <div>
                  <h1>{t("Your way of building", "你的构建方式")}</h1>
                  <p>
                    {t(
                      "A repeatable starting point, with room for each idea to be different.",
                      "可重复使用的起点，也为每个想法保留空间。",
                    )}
                  </p>
                </div>
                <span className="version-tag">v{data.profile.version}</span>
              </div>
              <div className="profile-grid">
                <div className="form-panel">
                  <label>
                    {t("Profile name", "工作流名称")}
                    <input
                      value={profile.name}
                      maxLength={80}
                      onChange={(e) =>
                        setProfile({ ...profile, name: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    {t("Build instructions", "构建说明")}
                    <textarea
                      className="profile-editor"
                      value={profile.instructions}
                      maxLength={12000}
                      onChange={(e) =>
                        setProfile({ ...profile, instructions: e.target.value })
                      }
                    />
                  </label>
                  <div className="form-footer">
                    <span>
                      {t(
                        "Changes apply to future builds.",
                        "修改仅用于未来构建。",
                      )}
                    </span>
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={saveProfile}
                    >
                      {busy
                        ? t("Saving…", "保存中…")
                        : t("Save profile", "保存工作流")}
                    </button>
                  </div>
                </div>
                <aside className="help-panel">
                  <SlidersHorizontal size={24} />
                  <h3>{t("Make the defaults yours.", "让默认设置适合你。")}</h3>
                  <p>
                    {t(
                      "Include your preferred style, tools, testing expectations, and what a finished result should contain.",
                      "加入界面风格、工具偏好、验证要求，以及交付结果应包含的内容。",
                    )}
                  </p>
                  <div className="help-rule">
                    <strong>
                      {t("A snapshot for every build", "每次构建都有快照")}
                    </strong>
                    <p>
                      {t(
                        "Each build keeps the exact profile version it started with. Later edits never rewrite an active build’s instructions.",
                        "每个任务保存启动时的工作流版本，后续修改不会覆盖活动任务的指令。",
                      )}
                    </p>
                  </div>
                  <div className="help-rule">
                    <strong>
                      {t("Preferences are not permissions", "偏好不等于授权")}
                    </strong>
                    <p>
                      {t(
                        "Publishing, external account changes, and paid services still need explicit authorization in the task.",
                        "发布、外部账户变更及付费服务仍需要在任务中明确授权。",
                      )}
                    </p>
                  </div>
                </aside>
              </div>
              <div className="data-tools">
                <div>
                  <h3>{t("Keep a copy of your work", "保留自己的数据")}</h3>
                  <p>
                    {t(
                      "Export your profile and build history as JSON. Runner keys are never included.",
                      "导出工作流和构建历史，不包含 runner 密钥。",
                    )}
                  </p>
                </div>
                <button
                  className="secondary"
                  onClick={() =>
                    act(async () =>
                      download(
                        demo ? data : await api("export"),
                        "build-desk-export.json",
                      ),
                    )
                  }
                >
                  <Download size={16} />
                  {t("Export workspace", "导出工作区")}
                </button>
              </div>
            </>
          )}
          {view === "guide" && (
            <>
              <div className="page-heading">
                <div>
                  <h1>
                    {t(
                      "From an idea to a working build.",
                      "从想法，到可运行的产品。",
                    )}
                  </h1>
                  <p>
                    {t(
                      "Connect once. Build from here or from a conversation with Dot.",
                      "连接一次，即可从这里或 Dot 聊天中开始构建。",
                    )}
                  </p>
                </div>
                <a
                  className="secondary"
                  href={`${repo}#readme`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <BookOpen size={16} />
                  {t("Full documentation", "完整文档")}
                </a>
              </div>
              <div className="guide-grid">
                <div className="guide-main">
                  <section className="guide-section">
                    <span className="guide-symbol">
                      <Monitor size={23} />
                    </span>
                    <h2>{t("Connect a machine", "连接机器")}</h2>
                    <p>
                      {t(
                        "Use Node.js 22.13 or newer on macOS, Linux, or WSL2. Sign in, create a machine, and save its runner key on that machine. No inbound ports are needed.",
                        "在 macOS、Linux 或 WSL2 上使用 Node.js 22.13 及以上版本。登录，创建机器，并将 runner 密钥保存在对应机器上，无需开放入站端口。",
                      )}
                    </p>
                    <div className="code-block">
                      <code>
                        git clone {repo}.git
                        <br />
                        cd build-desk
                        <br />
                        node runner/index.mjs connect --url{" "}
                        {typeof window !== "undefined"
                          ? window.location.origin
                          : "https://build-desk-james.jamesbonds520.chatgpt.site"}
                        <br />
                        node runner/index.mjs start
                      </code>
                      <button
                        className="icon-button"
                        title="Copy commands"
                        onClick={() =>
                          copy(
                            `git clone ${repo}.git\ncd build-desk\nnode runner/index.mjs connect --url ${window.location.origin}\nnode runner/index.mjs start`,
                          )
                        }
                      >
                        <Copy size={16} />
                      </button>
                    </div>
                    <p>
                      {t(
                        "The runner has no npm dependencies. Start with a connection check: it writes a sample page, verifies it, and returns a ZIP without calling a model.",
                        "Runner 不需要 npm 依赖。先执行连接检查：生成示例页面、验证并返回 ZIP，全程不调用模型。",
                      )}
                    </p>
                    <button
                      className="secondary"
                      onClick={() => newBuild("probe")}
                    >
                      <Play size={15} />
                      {t("Run a connection check", "运行连接检查")}
                    </button>{" "}
                    <a
                      className="subtle-link"
                      href="/downloads/build-desk-runner.zip"
                      download
                    >
                      {t("Download runner ZIP", "下载 Runner ZIP")}
                    </a>
                  </section>
                  <section className="guide-section">
                    <span className="guide-symbol">
                      <Terminal size={23} />
                    </span>
                    <h2>
                      {t("Enable real Codex builds", "启用真实 Codex 构建")}
                    </h2>
                    <p>
                      {t(
                        "Install Codex CLI and sign in with your existing account on the runner machine. Verify codex --version and codex login status, then enable execution explicitly.",
                        "在 runner 机器上安装 Codex CLI，使用已有账户登录。确认 codex --version 和 codex login status 正常，再明确启用执行。",
                      )}
                    </p>
                    <div className="code-block">
                      <code>
                        node runner/index.mjs start --enable-codex --observe
                      </code>
                      <button
                        className="icon-button"
                        title="Copy command"
                        onClick={() =>
                          copy(
                            "node runner/index.mjs start --enable-codex --observe",
                          )
                        }
                      >
                        <Copy size={16} />
                      </button>
                    </div>
                    <p>
                      {t(
                        "Builds use your existing Codex capacity. Build Desk does not supply model credits or enable a paid API. --observe is optional and shares only session titles and status with your private workspace.",
                        "构建使用你已有的 Codex 额度。Build Desk 不提供模型额度，也不会启用付费 API。--observe 为可选功能，会向私有工作区同步会话标题和状态。",
                      )}
                    </p>
                  </section>
                  <section className="guide-section">
                    <span className="guide-symbol">
                      <Link2 size={23} />
                    </span>
                    <h2>{t("Bring it into Dot", "在 Dot 中使用")}</h2>
                    <p>
                      {t(
                        "For the site owner, publishing creates a personal Build Desk plugin. In ChatGPT / Codex, open Plugins → Personal → Created by you, then install or connect Build Desk. If tools do not appear, start a new conversation. Other visitors can use the website and their runners; plugin distribution depends on the platform.",
                        "站点所有者发布后会获得个人 Build Desk 插件。在 ChatGPT / Codex 中进入 Plugins → Personal → Created by you，安装或连接 Build Desk。如果工具未出现，请开启新对话。其他访客可使用网站和自己的 runner，插件分发取决于平台支持。",
                      )}
                    </p>
                    <div className="prompt-example">
                      <span>{t("TRY SAYING", "试着说")}</span>
                      <p>
                        {t(
                          "“Check my machines, then build a reading list app using my Build Profile. Use a free solution and show me the result.”",
                          "“查看我的机器，然后按我的 Build Profile 做一个阅读清单应用。使用免费方案，完成后给我看结果。”",
                        )}
                      </p>
                      <button
                        className="text-button"
                        onClick={() =>
                          copy(
                            t(
                              "Use Build Desk to check my machines, then build a reading list app using my saved Build Profile. Use a free solution and show me the result.",
                              "使用 Build Desk 查看我的机器，然后按保存的 Build Profile 构建一个阅读清单应用。使用免费方案，完成后给我看结果。",
                            ),
                          )
                        }
                      >
                        <Copy size={14} />
                        {t("Copy prompt", "复制提示词")}
                      </button>
                    </div>
                  </section>
                </div>
                <aside className="guide-aside">
                  <h3>{t("What to expect", "使用说明")}</h3>
                  <p>
                    <Check size={16} />
                    {t(
                      "Private builds and machine inventory",
                      "私有构建与机器列表",
                    )}
                  </p>
                  <p>
                    <Check size={16} />
                    {t(
                      "A saved profile for every build",
                      "每次构建保存工作流快照",
                    )}
                  </p>
                  <p>
                    <Check size={16} />
                    {t(
                      "Live status while the runner is online",
                      "Runner 在线时更新状态",
                    )}
                  </p>
                  <p>
                    <Check size={16} />
                    {t("Downloadable source archives", "可下载源码压缩包")}
                  </p>
                  <hr />
                  <h3>{t("Worth knowing", "需要了解")}</h3>
                  <p>
                    {t(
                      "A sleeping machine cannot build. Keep it awake or use an always-on host.",
                      "休眠机器无法构建，请保持唤醒或使用常在线主机。",
                    )}
                  </p>
                  <p>
                    {t(
                      "Each machine runs one managed build at a time. Lost runs are interrupted, never automatically duplicated.",
                      "每台机器同时执行一个托管构建。失联任务标为中断，不会自动重复执行。",
                    )}
                  </p>
                  <p>
                    {t(
                      "Follow-ups start a new isolated build. Live steering and automatic cross-machine migration are not supported.",
                      "追加请求会启动独立构建，暂不支持实时引导或跨机器自动迁移。",
                    )}
                  </p>
                  <p>
                    {t(
                      "Dot tools are request-driven. Background push into a closed Dot conversation is not implemented.",
                      "Dot 工具按请求工作，暂不支持向已关闭对话主动推送。",
                    )}
                  </p>
                  <hr />
                  <button
                    className="secondary full"
                    onClick={async () => {
                      if (!("Notification" in window)) {
                        setError(
                          t(
                            "This browser does not support notifications.",
                            "此浏览器不支持通知。",
                          ),
                        );
                        return;
                      }
                      const p = await Notification.requestPermission();
                      setNotify(p === "granted");
                      setToast(
                        p === "granted"
                          ? t(
                              "Build notifications enabled while this page is open.",
                              "页面打开期间将通知构建结果。",
                            )
                          : t(
                              "Notifications were not enabled.",
                              "未启用通知。",
                            ),
                      );
                    }}
                  >
                    {notify
                      ? t("Notifications enabled", "通知已启用")
                      : t("Enable browser notifications", "启用浏览器通知")}
                  </button>
                  <small>
                    {t("This page must stay open.", "需要保持页面打开。")}
                  </small>
                </aside>
              </div>
            </>
          )}
          <footer className="footer">
            <span>Build Desk</span>
            <span>
              {t("Made for the work you want to do.", "为你想做的事而造。")}
            </span>
            <button
              className="text-button"
              onClick={() => {
                setView("guide");
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
            >
              {t("Help & setup", "帮助与设置")}
            </button>
          </footer>
        </div>
      </main>
      {task && (
        <div
          className="drawer-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setSelected(null);
          }}
        >
          <section
            className="drawer"
            role="dialog"
            aria-modal="true"
            aria-label={task.title}
          >
            <div className="drawer-top">
              <span className="tiny-label">
                {t("BUILD DETAILS", "构建详情")}
              </span>
              <button
                className="icon-button"
                aria-label="Close build details"
                onClick={() => setSelected(null)}
              >
                <X size={20} />
              </button>
            </div>
            <h2>{task.title}</h2>
            <div className="detail-meta">
              <Badge value={task.status} />
              <span>{machine(task.machine_id || task.target)}</span>
            </div>
            <div className="detail-actions">
              {task.status === "draft" && (
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => taskAction("queue")}
                >
                  <Play size={15} />
                  {t("Start build", "启动构建")}
                </button>
              )}
              {(active.includes(task.status) || task.status === "queued") && (
                <button
                  className="secondary"
                  disabled={busy || task.status === "cancel_requested"}
                  onClick={() => taskAction("cancel")}
                >
                  <Square size={14} />
                  {t("Stop build", "停止构建")}
                </button>
              )}
              {finalStates.includes(task.status) && (
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => taskAction("retry")}
                >
                  <RefreshCw size={14} />
                  {t("New attempt", "重新尝试")}
                </button>
              )}
              {task.has_artifact && !demo && (
                <a className="primary" href={`/api/tasks/${task.id}/artifact`}>
                  <Download size={15} />
                  {t("Download source", "下载源码")}
                </a>
              )}
              <button
                className="icon-button"
                title={t("Copy brief", "复制需求")}
                onClick={() =>
                  copy(
                    `${task.title}\n\n${task.brief}\n\nAcceptance:\n${task.acceptance}`,
                  )
                }
              >
                <Copy size={16} />
              </button>
              {!active.includes(task.status) && task.status !== "queued" && (
                <button
                  className="icon-button danger"
                  title={t("Delete build", "删除构建")}
                  onClick={() => {
                    if (
                      window.confirm(
                        t(
                          "Delete this build and its source archive?",
                          "删除此构建及其源码压缩包？",
                        ),
                      )
                    )
                      taskAction("delete");
                  }}
                >
                  <Trash2 size={16} />
                </button>
              )}
            </div>
            <div className="detail-section">
              <h3>{t("The brief", "需求")}</h3>
              <p className="pre-wrap">{task.brief}</p>
              <h4>{t("Done when", "验收标准")}</h4>
              <p className="pre-wrap">{task.acceptance}</p>
            </div>
            <div className="detail-section">
              <h3>
                {t("Build profile", "构建工作流")}
                <span>
                  {task.profile.name} · v{task.profile.version}
                </span>
              </h3>
              <details>
                <summary>
                  {t(
                    "View instructions used for this build",
                    "查看此构建使用的指令",
                  )}
                </summary>
                <p className="pre-wrap">{task.profile.instructions}</p>
              </details>
            </div>
            {task.result && (
              <div className="detail-section result-section">
                <h3>{t("Delivery report", "交付报告")}</h3>
                <p className="pre-wrap">{task.result}</p>
              </div>
            )}
            <div className="detail-section">
              <h3>
                {t("Activity", "活动记录")}
                <span>
                  {demo
                    ? t("Sample timeline", "示例时间线")
                    : t("Latest 150 events", "最近 150 条记录")}
                </span>
              </h3>
              <div className="timeline">
                {(demo
                  ? [
                      {
                        id: 1,
                        kind: "queued",
                        message: t(
                          "Build queued with the saved profile.",
                          "已使用保存的工作流加入队列。",
                        ),
                        created_at: task.created_at,
                      },
                      {
                        id: 2,
                        kind: task.status,
                        message: t(
                          "This is a simulated workspace. Connect a machine for real execution.",
                          "这是模拟工作区，连接机器后可真实执行。",
                        ),
                        created_at: task.updated_at,
                      },
                    ]
                  : events
                ).map((e) => (
                  <div className="timeline-event" key={e.id}>
                    <span className={`timeline-dot ${e.kind}`} />
                    <div>
                      <strong>{status(e.kind)}</strong>
                      <p>{e.message}</p>
                      <small>{ago(e.created_at)}</small>
                    </div>
                  </div>
                ))}
              </div>
              {!demo && events.length === 0 && (
                <p>{t("No events yet.", "暂无记录。")}</p>
              )}
            </div>
            {finalStates.includes(task.status) && (
              <div className="detail-section">
                <h3>{t("What comes next?", "下一步做什么？")}</h3>
                <p className="muted">
                  {t(
                    "Create a new isolated build with this brief and delivery summary. Previous source is restored from its archive when available.",
                    "使用当前需求和交付摘要创建独立构建，若有源码压缩包，将自动恢复之前的源码。",
                  )}
                </p>
                <textarea
                  value={followup}
                  maxLength={8000}
                  onChange={(e) => setFollowup(e.target.value)}
                  placeholder={t(
                    "Describe the next change…",
                    "描述下一步修改…",
                  )}
                />
                <button
                  className="secondary"
                  disabled={busy || !followup.trim()}
                  onClick={() => taskAction("followup")}
                >
                  {t("Create follow-up build", "创建后续构建")}
                </button>
              </div>
            )}
          </section>
        </div>
      )}
      {modal && (
        <div className="modal-backdrop">
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label={modal === "build" ? "New build" : "Connect a machine"}
          >
            <div className="modal-heading">
              <div>
                <h2>
                  {modal === "build"
                    ? t("Start with an idea.", "从想法开始。")
                    : t("Connect a machine", "连接机器")}
                </h2>
                <p>
                  {modal === "build"
                    ? t(
                        "A clear brief gives your agent a good place to start.",
                        "清晰的需求让 agent 有一个好的起点。",
                      )
                    : t(
                        "Your machine does the work. Build Desk keeps it organized.",
                        "机器执行工作，Build Desk 帮你管理。",
                      )}
                </p>
              </div>
              <button
                className="icon-button"
                aria-label="Close dialog"
                onClick={() => {
                  setModal(null);
                  setMachineKey("");
                }}
              >
                <X size={20} />
              </button>
            </div>
            {error && (
              <div className="error-banner modal-error" role="alert">
                {error}
              </div>
            )}
            {modal === "build" ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submit(false);
                }}
              >
                <label>
                  {t("Build name", "构建名称")}
                  <input
                    autoFocus
                    required
                    maxLength={120}
                    value={form.title}
                    onChange={(e) =>
                      setForm({ ...form, title: e.target.value })
                    }
                    placeholder={t(
                      "A reading list for the weekend",
                      "周末阅读清单",
                    )}
                  />
                </label>
                <label>
                  {t("What should it do?", "它应该做什么？")}
                  <textarea
                    required
                    rows={4}
                    maxLength={16000}
                    value={form.brief}
                    onChange={(e) =>
                      setForm({ ...form, brief: e.target.value })
                    }
                    placeholder={t(
                      "Who is it for? What should someone be able to do? Include the details that matter.",
                      "为谁设计？用户应该能做什么？请写下重要细节。",
                    )}
                  />
                </label>
                <label>
                  {t("Done when", "验收标准")}
                  <textarea
                    rows={2}
                    maxLength={4000}
                    value={form.acceptance}
                    onChange={(e) =>
                      setForm({ ...form, acceptance: e.target.value })
                    }
                    placeholder={t(
                      "e.g. I can add, edit, and filter books. My list survives a refresh.",
                      "例如：可以添加、编辑、筛选书籍，刷新后列表仍保留。",
                    )}
                  />
                </label>
                <div className="form-columns">
                  <label>
                    {t("Execution", "执行方式")}
                    <select
                      value={form.mode}
                      onChange={(e) =>
                        setForm({ ...form, mode: e.target.value })
                      }
                    >
                      <option value="codex">
                        {t("Codex · your existing account", "Codex · 已有账户")}
                      </option>
                      <option value="probe">
                        {t(
                          "Connection check · no model",
                          "连接检查 · 无模型调用",
                        )}
                      </option>
                    </select>
                  </label>
                  <label>
                    {t("Machine", "机器")}
                    <select
                      value={form.target}
                      onChange={(e) =>
                        setForm({ ...form, target: e.target.value })
                      }
                    >
                      <option value="">
                        {t(
                          "Automatic · next eligible machine",
                          "自动 · 下一台可用机器",
                        )}
                      </option>
                      {data.machines
                        .filter((m) => m.state !== "revoked")
                        .map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name} · {status(m.state)}
                          </option>
                        ))}
                    </select>
                  </label>
                </div>
                <div className="form-context">
                  <SlidersHorizontal size={16} />
                  <span>
                    {data.profile.name} · v{data.profile.version}
                  </span>
                </div>
                <p className="form-note">
                  {form.mode === "probe"
                    ? t(
                        "Creates a fixed sample page to verify your runner. It does not implement the brief and makes no model call.",
                        "生成固定示例页面以验证 runner，不实现需求，也不调用模型。",
                      )
                    : t(
                        "Uses your runner’s existing Codex capacity. Each build gets a new workspace. No paid API is enabled by Build Desk.",
                        "使用 runner 已有的 Codex 额度，每个构建创建独立工作区。Build Desk 不会启用付费 API。",
                      )}
                  {demo &&
                    ` ${t("You are in demo mode; this run will be simulated.", "当前为演示模式，此任务为模拟执行。")}`}
                </p>
                <div className="modal-footer">
                  <button
                    type="button"
                    className="secondary"
                    disabled={busy}
                    onClick={() => submit(true)}
                  >
                    {t("Save idea", "保存想法")}
                  </button>
                  <button className="primary" disabled={busy} type="submit">
                    <Play size={15} />
                    {busy
                      ? t("Starting…", "启动中…")
                      : t("Start build", "开始构建")}
                  </button>
                </div>
              </form>
            ) : (
              <>
                {demo ? (
                  <div className="connect-signin">
                    <Monitor size={36} strokeWidth={1.3} />
                    <h3>
                      {t("Make this workspace yours.", "让工作区属于你。")}
                    </h3>
                    <p>
                      {t(
                        "Sign in to create private builds and connect your machines. The sample workspace never runs code.",
                        "登录后创建私有构建并连接机器。示例工作区不会执行代码。",
                      )}
                    </p>
                    <a
                      className="primary"
                      href="/signin-with-chatgpt?return_to=/"
                      target="_top"
                    >
                      {t("Sign in with ChatGPT", "使用 ChatGPT 登录")}
                    </a>
                  </div>
                ) : machineKey ? (
                  <div className="key-setup">
                    <div className="success-note">
                      <CheckCircle2 size={18} />
                      {t(
                        "Machine registered. Save this key now; it is shown only once.",
                        "机器已注册。请立即保存密钥，仅显示一次。",
                      )}
                    </div>
                    <label>
                      {t("Runner key", "Runner 密钥")}
                      <div className="secret-field">
                        <input
                          readOnly
                          value={machineKey}
                          aria-label="Runner key"
                        />
                        <button
                          className="icon-button"
                          onClick={() => copy(machineKey)}
                          title="Copy runner key"
                        >
                          <Copy size={16} />
                        </button>
                      </div>
                    </label>
                    <p>
                      {t(
                        "On your machine, clone the repository or download the runner. Run this command, then paste the key at its hidden prompt:",
                        "在机器上克隆仓库或下载 runner，执行下面的命令，再在隐藏提示中粘贴密钥：",
                      )}
                    </p>
                    <div className="code-block">
                      <code>
                        node runner/index.mjs connect --url{" "}
                        {typeof window !== "undefined"
                          ? window.location.origin
                          : ""}
                      </code>
                      <button
                        className="icon-button"
                        onClick={() =>
                          copy(
                            `node runner/index.mjs connect --url ${window.location.origin}`,
                          )
                        }
                        title="Copy connection command"
                      >
                        <Copy size={16} />
                      </button>
                    </div>
                    <p>
                      {t("Then run:", "然后运行：")}{" "}
                      <code>node runner/index.mjs start</code>
                    </p>
                    <a
                      className="secondary"
                      href="/downloads/build-desk-runner.zip"
                      download
                    >
                      <Download size={16} />
                      {t("Download runner", "下载 Runner")}
                    </a>
                    <button
                      className="primary"
                      onClick={() => {
                        setMachineKey("");
                        setModal(null);
                        setView("machines");
                      }}
                    >
                      {t("I saved the key", "已保存密钥")}
                    </button>
                  </div>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      addMachine();
                    }}
                  >
                    <label>
                      {t("Machine name", "机器名称")}
                      <input
                        autoFocus
                        required
                        maxLength={80}
                        value={machineName}
                        onChange={(e) => setMachineName(e.target.value)}
                        placeholder={t("e.g. Studio Mac", "例如：工作室 Mac")}
                      />
                    </label>
                    <div className="info-strip">
                      {t(
                        "Create a key scoped to this machine. You can pause or revoke it at any time.",
                        "创建仅限此机器使用的密钥，随时可暂停或撤销。",
                      )}
                    </div>
                    <div className="modal-footer">
                      <button className="primary" disabled={busy} type="submit">
                        {busy
                          ? t("Creating…", "创建中…")
                          : t("Create runner key", "创建连接密钥")}
                      </button>
                    </div>
                  </form>
                )}
              </>
            )}
          </section>
        </div>
      )}
      {toast && (
        <div className="toast" role="status">
          <CheckCircle2 size={17} />
          {toast}
        </div>
      )}
    </div>
  );
}
