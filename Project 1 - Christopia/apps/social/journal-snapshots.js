export function pageContentSignature(page) {
  return JSON.stringify({
    icon: page?.icon ?? "📄",
    title: page?.title ?? "",
    blocks: Array.isArray(page?.blocks) ? page.blocks : [],
    favorite: Boolean(page?.favorite),
    trashed: Boolean(page?.trashed),
  });
}

export function snapshotPageMap(list) {
  return new Map(
    list
      .filter((p) => p && typeof p.id === "string")
      .map((p) => [p.id, pageContentSignature(p)]),
  );
}

export function changedPageIds(list, syncedPageSnapshots) {
  const ids = [];
  for (const p of list) {
    if (!p || typeof p.id !== "string") continue;
    if (syncedPageSnapshots.get(p.id) !== pageContentSignature(p)) ids.push(p.id);
  }
  return ids;
}
