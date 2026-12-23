"use strict";

function openDashboardStorage() {
  return new Promise(function (resolve, reject) {
    var request = indexedDB.open("third-realm-dashboard", 1);
    request.onupgradeneeded = function () {
      request.result.createObjectStore("tasks", { keyPath: "id" });
      request.result.createObjectStore("members", { keyPath: "id" });
    };
    request.onerror = function () { reject(request.error); };
    request.onsuccess = function () {
      var db = request.result;
      db.onversionchange = function () { db.close(); };
      resolve({
        list: function (name) {
          return new Promise(function (resolve, reject) {
            var tx = db.transaction(name);
            var rows = tx.objectStore(name).getAll();
            tx.oncomplete = function () { resolve(rows.result); };
            tx.onabort = function () { reject(tx.error); };
          });
        },
        change: function (name, id, update) {
          return new Promise(function (resolve, reject) {
            var tx = db.transaction(name, "readwrite");
            var store = tx.objectStore(name);
            var row = store.get(id);
            var updateError;
            row.onsuccess = function () {
              try {
                var next = update(row.result);
                if (next === undefined) store.delete(id);
                else store.put(Object.assign(next, { id: id }));
              } catch (error) {
                updateError = error;
                tx.abort();
              }
            };
            tx.oncomplete = function () { resolve(); };
            tx.onabort = function () { reject(updateError || tx.error); };
          });
        }
      });
    };
  });
}
