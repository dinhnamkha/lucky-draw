/*
 * storage.js
 * Thin Promise wrapper around IndexedDB. Everything the app needs to survive
 * a page reload or browser restart lives here: employees, prizes, winners,
 * event settings, and uploaded logo/audio blobs.
 */
(function (global) {
  'use strict';

  var DB_NAME = 'TetLuckyDraw2027';
  var DB_VERSION = 1;
  var STORES = ['employees', 'prizes', 'winners', 'settings', 'media'];

  var dbPromise = null;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains('employees')) db.createObjectStore('employees', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('prizes')) db.createObjectStore('prizes', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('winners')) db.createObjectStore('winners', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
        if (!db.objectStoreNames.contains('media')) db.createObjectStore('media', { keyPath: 'key' });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
    return dbPromise;
  }

  function tx(storeName, mode) {
    return openDB().then(function (db) {
      return db.transaction(storeName, mode).objectStore(storeName);
    });
  }

  function reqToPromise(req) {
    return new Promise(function (resolve, reject) {
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }

  var Storage = {
    async getAll(storeName) {
      var store = await tx(storeName, 'readonly');
      return reqToPromise(store.getAll());
    },
    async get(storeName, key) {
      var store = await tx(storeName, 'readonly');
      return reqToPromise(store.get(key));
    },
    async put(storeName, value) {
      var store = await tx(storeName, 'readwrite');
      return reqToPromise(store.put(value));
    },
    async putMany(storeName, values) {
      var store = await tx(storeName, 'readwrite');
      values.forEach(function (v) { store.put(v); });
      return new Promise(function (resolve, reject) {
        store.transaction.oncomplete = function () { resolve(); };
        store.transaction.onerror = function () { reject(store.transaction.error); };
      });
    },
    async delete(storeName, key) {
      var store = await tx(storeName, 'readwrite');
      return reqToPromise(store.delete(key));
    },
    async clear(storeName) {
      var store = await tx(storeName, 'readwrite');
      return reqToPromise(store.clear());
    },
    async clearAll() {
      for (var s of STORES) await this.clear(s);
    }
  };

  global.Storage = Storage;
})(window);
