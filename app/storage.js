const name = "chesslab-v2";
let conn;
function open() {
  if (conn) return conn;
  conn = new Promise((res, rej) => {
    const r = indexedDB.open(name, 2);
    r.onupgradeneeded = () => {
      for (const t of ["games", "analysis", "training"])
        if (!r.result.objectStoreNames.contains(t))
          r.result.createObjectStore(t, { keyPath: "id" });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.onblocked = () => rej(Error("Close old ChessLab tabs"));
  });
  return conn;
}
export async function list(t) {
  const db = await open();
  return new Promise((res, rej) => {
    const tx = db.transaction(t);
    const r = tx.objectStore(t).getAll();
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
export async function put(t, o) {
  return batch({ [t]: Array.isArray(o) ? o : [o] });
}
export async function batch(records) {
  const db = await open();
  return new Promise((res, rej) => {
    const tx = db.transaction(Object.keys(records), "readwrite");
    tx.oncomplete = res;
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error);
    for (const [t, os] of Object.entries(records))
      for (const o of os) tx.objectStore(t).put(o);
  });
}
export const pref = (key, def) => {
  try {
    return JSON.parse(localStorage.getItem("chesslab2:" + key)) ?? def;
  } catch {
    return def;
  }
};
export const setPref = (key, val) =>
  localStorage.setItem("chesslab2:" + key, JSON.stringify(val));
export async function removeGame(id) {
  const db = await open();
  return new Promise((ok, no) => {
    const t = db.transaction(["games", "analysis"], "readwrite");
    t.objectStore("games").delete(id);
    t.objectStore("analysis").delete(id);
    t.oncomplete = ok;
    t.onerror = () => no(t.error);
  });
}
