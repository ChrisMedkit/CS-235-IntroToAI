import { el } from "../../shared/components/dom.js";
import { TOOLS } from "../../shared/contracts/tools.js";

// Only catalog metadata and window identifiers are searchable. Never inspect a frame or file.
export function commandsFor(shell, controls, launchers) {
  const commands = [];
  function add(group, label, run, keywords = "") {
    commands.push({group, label, run, keywords});
  }
  for (const win of shell.apps()) {
    const tool = TOOLS.find(t => t.id === win.dataset.appId);
    if (!tool) continue;
    const number = tool.instancePolicy === "multiple" ? " " + win.id.split("-").pop() : "";
    add("Switch", tool.name + number + " · Desktop " + win.dataset.workspace,
      () => shell.focus(win), "window " + (win.hidden ? "minimized" : ""));
  }
  for (const tool of TOOLS) {
    if (shell.enabled(tool.id)) add("Open", tool.name, () => shell.open(tool.id), tool.id + " " + tool.category);
  }
  for (let n = 1; n <= 4; n++) {
    add("Switch", "Desktop " + n, () => shell.switchWorkspace(n), "workspace");
  }
  add("Window", "Cascade Windows", () => shell.cascadeWindows?.(), "arrange layout");
  add("Window", "Tile Windows (Grid)", () => shell.tileWindows?.(undefined, "grid"), "arrange layout");
  add("Window", "Tile Windows Side-by-Side", () => shell.tileWindows?.(undefined, "horizontal"), "arrange columns");
  add("Window", "Tile Windows Stacked", () => shell.tileWindows?.(undefined, "vertical"), "arrange rows");
  add("Window", "Restore Minimized Windows", () => shell.restoreAllMinimized?.(), "unminimize show");
  add("Window", "Toggle Always on Top", () => {
    const w = shell.active?.();
    if (w) shell.pin?.(w);
  }, "pin float top");
  add("Tools", "Drive", () => shell.openDrive(), "files");
  for (const [label, id] of [["Layouts","workspace-layouts"], ["Universe","universe-open"], ["Widgets","astra-widgets-open"]]) {
    add("Tools", label, () => launchers.getElementById(id)?.click());
  }
  add("Settings", "Desktop Preferences", controls.openPreferences, "theme wallpaper");
  add("Settings", "Task Manager", controls.openTaskManager, "windows");
  add("Settings", "App Catalog", controls.openCatalog, "enable disable");
  add("Settings", "Keyboard Shortcuts", controls.openShortcuts);
  add("Settings", "Notifications", controls.openNotifications);
  return commands;
}

export function searchCommands(commands, query) {
  const words = query.trim().toLowerCase().split(/\s+/);
  return commands.filter(({label, group, keywords}) => {
    const text = [group, label, keywords].join(" ").toLowerCase();
    return words.every(word => text.includes(word));
  });
}

export function showPalette(shell, controls, options = {}) {
  const returnFocus = options?.returnFocus ?? document.activeElement ?? null;
  const dialog = el("dialog", {className:"window command-palette", ariaLabel:"Command palette"});
  const close = el("button", {type:"button", textContent:"Close"});
  const search = el("input", {type:"search", placeholder:"Find a tool, window or action", maxLength:80,
    autocomplete:"off", spellcheck:false, ariaLabel:"Search commands"});
  const list = el("div", {id:"command-results", role:"listbox", ariaLabel:"Commands"});
  const status = el("div", {role:"status", className:"command-status"});
  search.setAttribute("role", "combobox");
  search.setAttribute("aria-controls", list.id);
  search.setAttribute("aria-expanded", "true");
  search.setAttribute("aria-autocomplete", "list");
  dialog.append(el("div", {className:"title-bar"}, el("strong", {textContent:"Commands"}), close),
    el("div", {className:"window-body"}, search, list, status));
  const commands = commandsFor(shell, controls, document);
  let matches, current;
  let executed = false;
  function select(index) {
    list.children[current]?.setAttribute("aria-selected", "false");
    if (!matches.length) return search.removeAttribute("aria-activedescendant");
    current = (index + matches.length) % matches.length;
    const option = list.children[current];
    option.setAttribute("aria-selected", "true");
    search.setAttribute("aria-activedescendant", option.id);
    option.scrollIntoView?.({block:"nearest"});
  }
  function execute(index) {
    if (!dialog.open || !matches[index]) return;
    executed = true;
    dialog.close();
    matches[index].run();
  }
  function render() {
    matches = searchCommands(commands, search.value);
    list.replaceChildren(...matches.map(({label, group}, i) => {
      const row = el("div", {role:"option", id:"command-" + i},
        el("small", {textContent:group}), el("span", {textContent:label}));
      row.onclick = () => execute(i);
      return row;
    }));
    status.textContent = matches.length ? matches.length + " results · ↑ ↓ Home End to select · Enter to run" : "No matches. Try a shorter search.";
    select(0);
  }
  search.oninput = render;
  search.onkeydown = event => {
    if (event.isComposing) return;
    if (event.key === "ArrowDown") select(current + 1);
    else if (event.key === "ArrowUp") select(current - 1);
    else if (event.key === "Home") select(0);
    else if (event.key === "End") select(matches.length - 1);
    else if (event.key === "Enter") execute(current);
    else if (event.key === "Escape") dialog.close();
    else return;
    event.preventDefault();
    event.stopPropagation();
  };
  close.onclick = () => dialog.close();
  dialog.onclose = () => {
    dialog.remove();
    if (!executed && returnFocus && returnFocus.isConnected !== false) {
      returnFocus.focus?.();
    }
  };
  document.body.append(dialog);
  dialog.showModal();
  render();
  search.focus();
}
