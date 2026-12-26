export const LIMITS = {
  messageText: 2000,
  postText: 5000,
  postTitle: 200,
  replyText: 2000,
  guestbookText: 1000,
  eventTitle: 200,
  eventDate: 64,
  eventText: 2000,
  photoAlbum: 100,
  photoTitle: 200,
  photoText: 1000,
  photoImageChars: 195_000,
  strokePoints: 1000,
  coordAbs: 100_000,
};

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, val] of Object.entries(props)) {
    if (val === undefined || val === null) continue;
    if (key === "className") {
      node.className = val;
    } else if (key === "dataset" && typeof val === "object") {
      for (const [dk, dv] of Object.entries(val)) {
        if (dv !== undefined && dv !== null) node.dataset[dk] = String(dv);
      }
    } else if (key.startsWith("aria") || key === "role" || key === "for" || key === "tabIndex") {
      const attrName = key === "for" ? "for" : key === "tabIndex" ? "tabindex" : key.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
      node.setAttribute(attrName, String(val));
    } else {
      node[key] = val;
    }
  }
  for (const child of children) {
    if (child !== undefined && child !== null && child !== false) {
      node.append(child);
    }
  }
  return node;
}
