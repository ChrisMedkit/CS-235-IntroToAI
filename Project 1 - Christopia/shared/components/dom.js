// Small DOM helpers shared by the page scripts.

/** Build an element: el("a", { href, textContent }, ...children). */
export const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

/** Keep an ordinary link even when the desktop can launch this app in a window. */
export function toolLink(tool, ...children) {
  const link = el("a", { href: (document.body.dataset.root ?? "") + tool.href }, ...children);
  link.dataset.appId = tool.id;
  return link;
}

/** Save text as a file in the visitor's Downloads. */
export function download(filename, text, type) {
  const a = el("a", { href: URL.createObjectURL(new Blob([text], { type })), download: filename });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000); // revoking at once can cancel the download in Firefox
}
