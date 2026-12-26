import test from "node:test";
import assert from "node:assert/strict";
import { commandsFor, searchCommands } from "../apps/desktop/command-palette.js";
import { matchShortcut } from "../apps/desktop/controls.js";

test("palette uses only catalog metadata, distinguishes windows and respects disabled apps", () => {
  const win = { id:"app-matrix-2", dataset:{appId:"matrix",workspace:"3",fileId:"private"}, hidden:true,
    get textContent(){ throw Error("Window contents are private"); } };
  let focused;
  const commands = commandsFor({apps:()=>[win],enabled:id=>id!=="journal",focus:w=>focused=w}, {}, {});
  assert.equal(searchCommands(commands,"journal").length,0);
  assert.equal(searchCommands(commands,"private").length,0);
  const matches = searchCommands(commands,"3   MINIMIZED matrix");
  assert.equal(matches.length,1);
  assert.match(matches[0].label,/Matrix Lab 2/);
  matches[0].run();
  assert.equal(focused,win);
  assert.equal(searchCommands(commands,"open matrix").length,1);
});

test("desktop find shortcut works in frames without taking app shortcuts", () => {
  assert.equal(matchShortcut({key:"F",altKey:true,shiftKey:true},{inFrame:true}).action,"commands");
  assert.equal(matchShortcut({key:"k",metaKey:true}),null);
  assert.equal(matchShortcut({key:"k",ctrlKey:true}),null);
});
