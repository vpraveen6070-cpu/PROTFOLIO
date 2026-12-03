/* ==========================================
   UPLOAD.JS - Gallery, Certificates, Videos
   Admin content management (localStorage)
   ========================================== */

'use strict';

// =============================================
// STORAGE UTILITIES (Firestore + LocalStorage Fallback)
// =============================================
let db = null;

// Initialize Firebase if config is valid
if (typeof firebase !== 'undefined' && window.firebaseConfig && window.firebaseConfig.apiKey !== 'YOUR_API_KEY') {
  try {
    if (!firebase.apps.length) {
      firebase.initializeApp(window.firebaseConfig);
      console.log("Firebase initialized successfully! 🔥");
    }
    db = firebase.firestore();
  } catch (err) {
    console.error("Firebase initialization failed:", err);
  }
}

// Modern cross-tab broadcast channel for instantaneous real-time sync
const syncChannel = (typeof BroadcastChannel !== 'undefined') ? new BroadcastChannel('portfolio_sync') : null;
if (syncChannel) {
  syncChannel.onmessage = (event) => {
    if (event && event.data && event.data.key) {
      triggerGlobalReRender();
    }
  };
}

function triggerGlobalReRender() {
  if (typeof renderUploadedCerts === 'function') renderUploadedCerts();
  if (typeof renderProjects === 'function') renderProjects();
  if (typeof renderUploadedVideos === 'function') renderUploadedVideos();
  if (typeof renderUploadedResume === 'function') renderUploadedResume();
  if (typeof window.renderAdminCerts === 'function') window.renderAdminCerts();
  if (typeof window.renderAdminProjects === 'function') window.renderAdminProjects();
  if (typeof window.renderAdminResume === 'function') window.renderAdminResume();
  if (typeof window.renderAdminMessages === 'function') window.renderAdminMessages();
  if (typeof window.updateStats === 'function') window.updateStats();
}

function dispatchStorageChange(key) {
  let dispatched = false;
  try {
    window.dispatchEvent(new CustomEvent('portfolioDataChanged', { detail: { key } }));
    dispatched = true;
  } catch (e) {}
  if (syncChannel) {
    try {
      syncChannel.postMessage({ key, timestamp: Date.now() });
    } catch (e) {}
  }
  if (!dispatched) {
    triggerGlobalReRender();
  }
}

window.addEventListener('storage', (e) => {
  if (!e.key || ['portfolio-certs', 'portfolio-projects', 'portfolio-videos', 'portfolio-messages', 'portfolio-resume', 'portfolio-resume-deleted'].includes(e.key)) {
    triggerGlobalReRender();
  }
});

window.addEventListener('portfolioDataChanged', () => {
  triggerGlobalReRender();
});

// =============================================
// INDEXEDDB ENGINE (Unlimited Local Storage)
// =============================================
const IDB_NAME = 'PortfolioStorageDB';
const IDB_STORE = 'portfolio_store';

function openIDB() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      return reject(new Error('IndexedDB not supported'));
    }
    const request = indexedDB.open(IDB_NAME, 1);
    request.onupgradeneeded = (e) => {
      const dbInstance = e.target.result;
      if (!dbInstance.objectStoreNames.contains(IDB_STORE)) {
        dbInstance.createObjectStore(IDB_STORE);
      }
    };
    request.onsuccess = (e) => resolve(e.target.result);
    request.onerror = (e) => reject(e.target.error);
  });
}

const IDB = {
  get: async (key) => {
    try {
      const dbInstance = await openIDB();
      return new Promise((resolve) => {
        const tx = dbInstance.transaction(IDB_STORE, 'readonly');
        const store = tx.objectStore(IDB_STORE);
        const req = store.get(key);
        req.onsuccess = () => resolve(req.result !== undefined ? req.result : null);
        req.onerror = () => resolve(null);
      });
    } catch (e) {
      return null;
    }
  },
  set: async (key, val) => {
    try {
      const dbInstance = await openIDB();
      return new Promise((resolve) => {
        const tx = dbInstance.transaction(IDB_STORE, 'readwrite');
        const store = tx.objectStore(IDB_STORE);
        const req = store.put(val, key);
        req.onsuccess = () => resolve(true);
        req.onerror = () => resolve(false);
      });
    } catch (e) {
      return false;
    }
  },
  remove: async (key) => {
    try {
      const dbInstance = await openIDB();
      return new Promise((resolve) => {
        const tx = dbInstance.transaction(IDB_STORE, 'readwrite');
        const store = tx.objectStore(IDB_STORE);
        const req = store.delete(key);
        req.onsuccess = () => resolve(true);
        req.onerror = () => resolve(false);
      });
    } catch (e) {
      return false;
    }
  }
};

// =============================================
// DELETED ITEMS TOMBSTONE TRACKING (Prevents Zombie Data)
// =============================================
async function getDeletedIds(key) {
  const idbDeleted = (await IDB.get(`portfolio_deleted_${key}`)) || [];
  let lsDeleted = [];
  try {
    lsDeleted = JSON.parse(localStorage.getItem(`portfolio_deleted_${key}`)) || [];
  } catch (e) { lsDeleted = []; }
  return new Set([...idbDeleted, ...lsDeleted].map(String));
}

async function recordDeletedId(key, id) {
  const strId = String(id);
  const set = await getDeletedIds(key);
  set.add(strId);
  const arr = Array.from(set);
  await IDB.set(`portfolio_deleted_${key}`, arr);
  try { localStorage.setItem(`portfolio_deleted_${key}`, JSON.stringify(arr)); } catch (e) {}
  return set;
}

async function unrecordDeletedId(key, id) {
  const strId = String(id);
  const set = await getDeletedIds(key);
  if (set.has(strId)) {
    set.delete(strId);
    const arr = Array.from(set);
    await IDB.set(`portfolio_deleted_${key}`, arr);
    try { localStorage.setItem(`portfolio_deleted_${key}`, JSON.stringify(arr)); } catch (e) {}
  }
}

async function clearAllDeletedIds(key) {
  await IDB.remove(`portfolio_deleted_${key}`);
  try { localStorage.removeItem(`portfolio_deleted_${key}`); } catch (e) {}
}

const Storage = {
  get: async (key) => {
    const deletedSet = await getDeletedIds(key);
    let localData = await IDB.get(key);

    if (localData === null || !Array.isArray(localData)) {
      try {
        const ls = JSON.parse(localStorage.getItem(key));
        if (Array.isArray(ls) && ls.length > 0) {
          localData = ls;
          await IDB.set(key, localData);
        }
      } catch (e) {
        localData = [];
      }
    }
    if (!Array.isArray(localData)) localData = [];

    // Filter out any locally deleted items
    localData = localData.filter(item => item && item.id && !deletedSet.has(String(item.id)));

    if (db) {
      try {
        const snapshot = await db.collection(key).get();
        
        // Clean up any deleted documents still in Firestore
        for (const doc of snapshot.docs) {
          if (deletedSet.has(String(doc.id))) {
            db.collection(key).doc(doc.id).delete().catch(() => {});
          }
        }

        const firestoreDocs = snapshot.docs
          .filter(doc => !deletedSet.has(String(doc.id)))
          .map(doc => ({ id: doc.id, ...doc.data() }));

        // Firestore is authoritative when connected: update local storage to match cloud
        await IDB.set(key, firestoreDocs);
        try { localStorage.setItem(key, JSON.stringify(firestoreDocs)); } catch (e) {}
        return firestoreDocs;
      } catch (err) {
        console.warn("Firestore fetch error, falling back to local storage:", err);
      }
    }
    await IDB.set(key, localData);
    try { localStorage.setItem(key, JSON.stringify(localData)); } catch (e) {}
    return localData || [];
  },
  
  set: async (key, data) => {
    const deletedSet = await getDeletedIds(key);
    const cleanData = Array.isArray(data)
      ? data.filter(item => item && item.id && !deletedSet.has(String(item.id)))
      : data;

    await IDB.set(key, cleanData);
    try {
      localStorage.setItem(key, JSON.stringify(cleanData));
    } catch (quotaErr) {
      console.warn("localStorage full, stored in IndexedDB (Unlimited mode) ✓");
    }
    dispatchStorageChange(key);
    if (db) {
      try {
        if (Array.isArray(cleanData)) {
          for (const item of cleanData) {
            if (item && item.id) {
              await db.collection(key).doc(String(item.id)).set(item);
            }
          }
        } else if (typeof cleanData === 'object' && cleanData !== null) {
          await db.collection(key).doc(cleanData.id || 'single').set(cleanData);
        }
      } catch (err) {
        console.warn("Firestore set error:", err);
      }
    }
  },
  
  add: async (key, item) => {
    item.id = String(item.id || (Date.now() + Math.floor(Math.random() * 1000000)));
    await unrecordDeletedId(key, item.id);

    let arr = await IDB.get(key);
    if (!arr || !Array.isArray(arr)) {
      try {
        arr = JSON.parse(localStorage.getItem(key)) || [];
      } catch (e) {
        arr = [];
      }
    }

    const deletedSet = await getDeletedIds(key);
    arr = arr.filter(i => i && i.id && !deletedSet.has(String(i.id)));

    if (!arr.some(i => String(i.id) === String(item.id))) {
      arr.unshift(item);
      await IDB.set(key, arr);
      try {
        localStorage.setItem(key, JSON.stringify(arr));
      } catch (quotaErr) {
        console.warn("localStorage full, saved safely in IndexedDB (Unlimited storage mode) ✓");
      }
      dispatchStorageChange(key);
    }

    if (db && (key === 'portfolio-certs' || key === 'portfolio-projects' || key === 'portfolio-videos' || key === 'portfolio-messages')) {
      try {
        await db.collection(key).doc(item.id).set(item);
        console.log(`Saved ${key}/${item.id} to Firestore 🔥`);
      } catch (err) {
        console.warn("Firestore add error (saved locally):", err);
      }
    }
    return item;
  },
  
  remove: async (key, id) => {
    const stringId = String(id);
    await recordDeletedId(key, stringId);

    let arr = await IDB.get(key);
    if (!arr || !Array.isArray(arr)) {
      try {
        arr = JSON.parse(localStorage.getItem(key)) || [];
      } catch (e) {
        arr = [];
      }
    }
    arr = arr.filter(i => i && String(i.id) !== stringId);
    await IDB.set(key, arr);
    try {
      localStorage.setItem(key, JSON.stringify(arr));
    } catch (e) {}

    if (db) {
      try {
        await db.collection(key).doc(stringId).delete();
        console.log(`Deleted ${key}/${stringId} from Firestore 🔥`);
      } catch (err) {
        console.warn("Firestore delete error:", err);
      }
    }
    dispatchStorageChange(key);
    return arr;
  },

  removeResume: async () => {
    localStorage.setItem(RESUME_DELETED_KEY, String(Date.now()));
    await clearResumeLocally();
    await deleteResumeFromFirestore();
    dispatchStorageChange(RESUME_KEY);
  },

  clear: async (key) => {
    await clearAllDeletedIds(key);
    await IDB.remove(key);
    try { localStorage.setItem(key, JSON.stringify([])); } catch (e) {}
    if (key === 'portfolio-certs') localStorage.setItem('portfolio-certs-init', 'true');
    if (key === 'portfolio-projects') localStorage.setItem('portfolio-projects-init', 'true');
    dispatchStorageChange(key);
    if (db) {
      try {
        const snapshot = await db.collection(key).get();
        if (!snapshot.empty) {
          const batch = db.batch();
          snapshot.docs.forEach(doc => batch.delete(doc.ref));
          await batch.commit();
        }
        console.log(`Cleared ${key} from Firestore 🔥`);
      } catch (err) {
        console.warn(`Firestore clear error for ${key}:`, err);
      }
    }
  },

  clearAll: async () => {
    const keys = ['portfolio-certs', 'portfolio-projects', 'portfolio-videos', 'portfolio-messages', 'portfolio-resume'];
    for (const key of keys) {
      await clearAllDeletedIds(key);
      await IDB.remove(key);
      if (key === RESUME_KEY) {
        await deleteResumeFromFirestore();
      } else {
        try { localStorage.setItem(key, JSON.stringify([])); } catch (e) {}
        if (db) {
          try {
            const snapshot = await db.collection(key).get();
            if (!snapshot.empty) {
              const batch = db.batch();
              snapshot.docs.forEach(doc => batch.delete(doc.ref));
              await batch.commit();
            }
            console.log(`Cleared ${key} from Firestore 🔥`);
          } catch (err) {
            console.warn(`Firestore clear error for ${key}:`, err);
          }
        }
      }
    }
    localStorage.setItem('portfolio-certs-init', 'true');
    localStorage.setItem('portfolio-projects-init', 'true');
    localStorage.setItem(RESUME_DELETED_KEY, String(Date.now()));
    await clearResumeLocally();
    keys.forEach(k => dispatchStorageChange(k));
  }
};

// =============================================
// IMAGE COMPRESSION & FILE READER UTILITIES
// =============================================
function compressImage(file, maxWidth = 1200, maxHeight = 1200, quality = 0.78) {
  return new Promise((resolve) => {
    if (!file) return resolve(null);
    if (!file.type || !file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = (e) => resolve(e.target.result);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        if (width > maxWidth || height > maxHeight) {
          if (width / height > maxWidth / maxHeight) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          } else {
            width = Math.round((width * maxHeight) / height);
            height = maxHeight;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        if (dataUrl.length > 800000) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.65);
        }
        resolve(dataUrl);
      };
      img.onerror = () => resolve(e.target.result);
      img.src = e.target.result;
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(e.target.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// =============================================
// PDF TO HIGH-RES IMAGE CONVERTER
// =============================================
async function convertPdfToImage(fileOrDataUrl) {
  try {
    if (typeof pdfjsLib === 'undefined') {
      console.warn("PDF.js library not available");
      return null;
    }
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

    let arrayBuffer;
    if (fileOrDataUrl instanceof File || fileOrDataUrl instanceof Blob) {
      arrayBuffer = await fileOrDataUrl.arrayBuffer();
    } else if (typeof fileOrDataUrl === 'string' && fileOrDataUrl.startsWith('data:application/pdf')) {
      const base64 = fileOrDataUrl.split(',')[1];
      const binaryStr = atob(base64);
      const len = binaryStr.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binaryStr.charCodeAt(i);
      }
      arrayBuffer = bytes.buffer;
    } else {
      return null;
    }

    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    const page = await pdf.getPage(1);
    
    // Scale 1.8 for crisp quality while fitting well under Firestore 1MB document limit
    const viewport = page.getViewport({ scale: 1.8 });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext('2d');

    await page.render({ canvasContext: ctx, viewport: viewport }).promise;
    let dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    if (dataUrl.length > 800000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.68);
    }
    return dataUrl;
  } catch (err) {
    console.warn("PDF to Image conversion error:", err);
    return null;
  }
}

// =============================================
// CERTIFICATE UPLOAD (for admin & portfolio)
// =============================================
async function addCertificate(certData) {
  let dataURL = certData.file || '';
  if (certData.fileObject) {
    dataURL = await compressImage(certData.fileObject);
  }
  const cert = {
    id: String(certData.id || (Date.now() + Math.floor(Math.random() * 1000000))),
    name: certData.name || 'Untitled Certificate',
    issuer: certData.issuer || 'Official Credential',
    category: certData.category || 'General',
    date: certData.date || new Date().toLocaleDateString('en-IN', { year: 'numeric', month: 'long' }),
    link: certData.link || '',
    file: dataURL,
    type: certData.type || (dataURL && dataURL.startsWith('data:image') ? 'image/jpeg' : (dataURL.startsWith('data:application/pdf') ? 'application/pdf' : 'image/jpeg')),
    icon: certData.icon || '🏅',
    bg: certData.bg || ''
  };
  const added = await Storage.add('portfolio-certs', cert);
  dispatchStorageChange('portfolio-certs');
  return added;
}

async function handleCertUpload(files, category = 'General') {
  const results = [];
  for (const file of files) {
    if (!file.type.match(/image\/*|application\/pdf/)) continue;
    let dataURL = '';
    if (file.type === 'application/pdf' || file.name.endsWith('.pdf')) {
      dataURL = await convertPdfToImage(file);
      if (!dataURL) dataURL = await compressImage(file);
    } else {
      dataURL = await compressImage(file);
    }
    if (!dataURL) continue;

    const cleanName = file.name.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ');
    const formattedName = cleanName.charAt(0).toUpperCase() + cleanName.slice(1);
    const cert = {
      id: String(Date.now() + Math.floor(Math.random() * 1000000)),
      name: formattedName,
      issuer: 'Verified Credential',
      category: category || 'General',
      file: dataURL,
      type: 'image/jpeg',
      date: new Date().toLocaleDateString('en-IN', { year: 'numeric', month: 'long' }),
      link: ''
    };
    const added = await Storage.add('portfolio-certs', cert);
    if (added) {
      results.push(cert);
    }
  }
  if (results.length > 0) {
    dispatchStorageChange('portfolio-certs');
  }
  return results;
}

// =============================================
// RESUME STORAGE & UPLOAD HELPERS
// =============================================
const RESUME_KEY = 'portfolio-resume';
const RESUME_DELETED_KEY = 'portfolio-resume-deleted';
const FIRESTORE_RESUME_DOC = 'current-resume';
const FIRESTORE_CHUNK_SIZE = 700000;

function getResumeTimestamp(resume) {
  if (!resume) return 0;
  if (typeof resume.uploadedAt === 'number' && !Number.isNaN(resume.uploadedAt)) {
    return resume.uploadedAt;
  }
  const parsed = resume.date ? Date.parse(resume.date) : NaN;
  return Number.isNaN(parsed) ? 0 : parsed;
}

function isResumeBlockedByTombstone(resume) {
  const flag = localStorage.getItem(RESUME_DELETED_KEY);
  if (!flag) return false;
  if (flag === 'true') return true;
  const deletedAt = Number(flag);
  if (!Number.isFinite(deletedAt)) return true;
  if (!resume) return true;
  // Ignore stale deletion tombstones if the resume was uploaded strictly afterward.
  if (getResumeTimestamp(resume) > deletedAt) {
    localStorage.removeItem(RESUME_DELETED_KEY);
    return false;
  }
  return true;
}

async function saveResumeLocally(resume) {
  if (!resume || !resume.file) return;
  await IDB.set(RESUME_KEY, resume);
  try {
    localStorage.setItem(RESUME_KEY, JSON.stringify(resume));
  } catch (quotaErr) {
    console.warn('localStorage full for resume, stored in IndexedDB ✓');
    try { localStorage.removeItem(RESUME_KEY); } catch (e) {}
  }
}

async function clearResumeLocally() {
  try { localStorage.removeItem(RESUME_KEY); } catch (e) {}
  await IDB.remove(RESUME_KEY);
}

async function getLocalResume() {
  let idbResume = await IDB.get(RESUME_KEY);
  if (!idbResume || !idbResume.file) idbResume = null;

  let lsResume = null;
  try {
    const raw = localStorage.getItem(RESUME_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.file) lsResume = parsed;
    }
  } catch (e) {
    lsResume = null;
  }

  let best = null;
  if (idbResume && lsResume) {
    best = getResumeTimestamp(lsResume) > getResumeTimestamp(idbResume) ? lsResume : idbResume;
  } else {
    best = idbResume || lsResume;
  }

  if (!best || isResumeBlockedByTombstone(best)) return null;
  return best;
}

async function deleteResumeFromFirestore() {
  if (!db) return;
  try {
    const snapshot = await db.collection(RESUME_KEY).get();
    if (!snapshot.empty) {
      const batch = db.batch();
      snapshot.docs.forEach(doc => batch.delete(doc.ref));
      await batch.commit();
    }
    console.log("Deleted resume from Firestore 🔥");
  } catch (err) {
    try {
      await db.collection(RESUME_KEY).doc(FIRESTORE_RESUME_DOC).delete();
      console.log("Deleted resume from Firestore 🔥");
    } catch (innerErr) {
      console.warn("Firestore delete resume error:", innerErr);
    }
  }
}

async function saveResumeToFirestore(resume) {
  if (!db || !resume || !resume.file) return false;
  try {
    const existing = await db.collection(RESUME_KEY).get().catch(() => null);
    if (existing && !existing.empty) {
      const chunkDocs = existing.docs.filter(d => d.id !== FIRESTORE_RESUME_DOC);
      if (chunkDocs.length > 0) {
        const batch = db.batch();
        chunkDocs.forEach(d => batch.delete(d.ref));
        await batch.commit();
      }
    }

    if (resume.file.length <= FIRESTORE_CHUNK_SIZE) {
      const payload = { ...resume, chunked: false, chunkCount: 0, syncedToCloud: true };
      await db.collection(RESUME_KEY).doc(FIRESTORE_RESUME_DOC).set(payload);
    } else {
      const uploadId = resume.uploadedAt || Date.now();
      const totalChunks = Math.ceil(resume.file.length / FIRESTORE_CHUNK_SIZE);
      for (let i = 0; i < totalChunks; i++) {
        const slice = resume.file.slice(i * FIRESTORE_CHUNK_SIZE, (i + 1) * FIRESTORE_CHUNK_SIZE);
        await db.collection(RESUME_KEY).doc(`${FIRESTORE_RESUME_DOC}-chunk-${i}`).set({
          uploadId,
          index: i,
          data: slice
        });
      }
      await db.collection(RESUME_KEY).doc(FIRESTORE_RESUME_DOC).set({
        id: FIRESTORE_RESUME_DOC,
        name: resume.name,
        type: resume.type,
        date: resume.date,
        uploadedAt: uploadId,
        chunked: true,
        chunkCount: totalChunks,
        uploadId,
        file: '',
        syncedToCloud: true
      });
    }
    console.log("Resume uploaded to Firestore 🔥");
    return true;
  } catch (err) {
    console.warn("Firestore resume upload error:", err);
    return false;
  }
}

async function reassembleResumeDoc(docData) {
  if (!docData) return null;
  if (!docData.chunked) {
    return docData.file ? { ...docData, syncedToCloud: true } : null;
  }
  const count = Number(docData.chunkCount) || 0;
  if (count <= 0) return null;
  const chunkRefs = Array.from({ length: count }, (_, i) =>
    db.collection(RESUME_KEY).doc(`${FIRESTORE_RESUME_DOC}-chunk-${i}`).get()
  );
  const chunkSnaps = await Promise.all(chunkRefs);
  let assembled = '';
  for (let i = 0; i < chunkSnaps.length; i++) {
    const snap = chunkSnaps[i];
    if (!snap.exists) return null;
    const cdata = snap.data();
    if (docData.uploadId && cdata.uploadId !== docData.uploadId) return null;
    assembled += cdata.data || '';
  }
  if (!assembled) return null;
  return { ...docData, file: assembled, chunked: false, syncedToCloud: true };
}

async function getResume({ fetchCloud = true } = {}) {
  const localResume = await getLocalResume();

  if (db && fetchCloud) {
    try {
      const doc = await db.collection(RESUME_KEY).doc(FIRESTORE_RESUME_DOC).get();
      if (doc.exists) {
        const cloudResume = await reassembleResumeDoc(doc.data());
        if (cloudResume) {
          if (isResumeBlockedByTombstone(cloudResume)) {
            await deleteResumeFromFirestore();
            return null;
          }
          const cloudTime = getResumeTimestamp(cloudResume);
          const localTime = getResumeTimestamp(localResume);
          const isSameSynced = localResume
            && localResume.syncedToCloud === true
            && cloudTime === localTime
            && localResume.name === cloudResume.name
            && localResume.file === cloudResume.file;
          if (isSameSynced) {
            return localResume;
          }
          if (!localResume || cloudTime > localTime || (cloudTime === localTime && localResume.syncedToCloud !== false)) {
            await saveResumeLocally(cloudResume);
            return cloudResume;
          }
        }
      } else if (localResume && localResume.syncedToCloud !== false) {
        await clearResumeLocally();
        return null;
      }
    } catch (e) {
      console.warn("Error fetching resume from Firestore:", e);
    }
  }

  return localResume;
}

async function handleResumeUpload(file) {
  if (!file || file.size === 0) return null;
  const dataURL = await readFileAsDataURL(file);
  const commaIdx = typeof dataURL === 'string' ? dataURL.indexOf(',') : -1;
  if (!dataURL || commaIdx === -1 || commaIdx === dataURL.length - 1) return null;

  const now = Date.now();
  const resume = {
    id: FIRESTORE_RESUME_DOC,
    name: file.name,
    file: dataURL,
    type: file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream'),
    date: new Date(now).toISOString(),
    uploadedAt: now,
    syncedToCloud: false
  };

  // Clear delete tombstone before persisting so listeners and UI treat the replacement as active.
  localStorage.removeItem(RESUME_DELETED_KEY);
  await saveResumeLocally(resume);

  if (db) {
    const synced = await saveResumeToFirestore(resume);
    if (synced) {
      resume.syncedToCloud = true;
      await saveResumeLocally(resume);
    }
  }

  dispatchStorageChange(RESUME_KEY);
  await renderUploadedResume(resume);
  return resume;
}

// =============================================
// VIDEO UPLOAD / EMBED
// =============================================
async function addVideoEmbed(title, embedUrl, description) {
  const video = {
    id: String(Date.now() + Math.floor(Math.random() * 1000000)),
    title,
    embedUrl,
    description,
    date: new Date().toISOString(),
  };
  await Storage.add('portfolio-videos', video);
  return video;
}

// =============================================
// CERTIFICATES RETRIEVAL
// =============================================
const DEFAULT_CERTS = [
  {
    id: 'cert-def-1',
    name: 'GDG WOWFest 2026 Participation Certificate',
    issuer: 'Google Developer Groups',
    category: 'AI & ML',
    date: 'July 2026',
    icon: '🏆',
    bg: 'radial-gradient(circle at 50% 30%, rgba(212, 175, 55, 0.2), rgba(10, 12, 18, 0.98))'
  },
  {
    id: 'cert-def-2',
    name: 'Web Development Internship Certificate',
    issuer: 'GenZ Educate Wing',
    category: 'Web Development',
    date: 'July 2026',
    icon: '💻',
    bg: 'radial-gradient(circle at 50% 30%, rgba(99, 102, 241, 0.2), rgba(10, 12, 18, 0.98))'
  }
];

async function getCerts() {
  let local = [];
  const hasInit = localStorage.getItem('portfolio-certs-init');
  const deletedSet = await getDeletedIds('portfolio-certs');
  try {
    local = await Storage.get('portfolio-certs');
    // Only seed local defaults if database is not present and storage was never initialized
    if (!db && (!local || local.length === 0) && !hasInit && localStorage.getItem('portfolio-certs') === null) {
      const initialCerts = DEFAULT_CERTS.filter(c => !deletedSet.has(String(c.id)));
      if (initialCerts.length > 0) {
        await Storage.set('portfolio-certs', initialCerts);
        local = initialCerts;
      }
      localStorage.setItem('portfolio-certs-init', 'true');
    } else {
      localStorage.setItem('portfolio-certs-init', 'true');
    }
  } catch (e) { local = []; }
  
  return (local || []).filter(c => c && c.id && !deletedSet.has(String(c.id)));
}

async function renderUploadedCerts() {
  const allCerts = await getCerts();
  const grid = document.getElementById('certs-grid');
  if (!grid) return;

  const manageBtn = document.querySelector('#certificates .btn-secondary');
  if (manageBtn && manageBtn.parentElement) {
    manageBtn.parentElement.style.display = allCerts.length > 0 ? 'block' : 'none';
  }

  if (!allCerts || allCerts.length === 0) {
    grid.innerHTML = `
      <div style="grid-column: 1 / -1; text-align: center; padding: 3.5rem 2rem; background: var(--bg-card, rgba(15,15,15,0.85)); border: 1px dashed var(--border-color, rgba(212,175,55,0.3)); border-radius: 20px; backdrop-filter: blur(10px); max-width: 580px; margin: 0 auto;">
        <div style="font-size: 3.2rem; margin-bottom: 0.8rem; filter: drop-shadow(0 0 12px rgba(212,175,55,0.4));">📜</div>
        <h3 style="color: var(--text-primary, #ffffff); font-size: 1.25rem; font-weight: 700; margin-bottom: 0.5rem;">No Certificates Added Yet</h3>
        <p style="color: var(--text-secondary, #a0a0a0); font-size: 0.92rem; line-height: 1.6; margin: 0 auto 1.5rem; max-width: 440px;">Upload your certificates in the Admin Panel to showcase your verified credentials here in real-time.</p>
        <a href="admin/admin.html" class="btn-primary" style="display: inline-flex; align-items: center; gap: 0.5rem; padding: 0.75rem 1.6rem; font-size: 0.88rem; border-radius: 50px; font-weight: 600;">
          ⚙ Upload Certificates in Admin
        </a>
      </div>
    `;
    return;
  }

  // Convert any legacy base64 PDFs to crisp image representations dynamically
  for (const cert of allCerts) {
    if (cert.file && cert.file.startsWith('data:application/pdf')) {
      const converted = await convertPdfToImage(cert.file);
      if (converted) {
        cert.file = converted;
        cert.type = 'image/jpeg';
        await Storage.add('portfolio-certs', cert);
      }
    }
  }

  const certs = allCerts;

  grid.innerHTML = certs.map((cert, idx) => {
    let previewContent = '';
    const hasImage = cert.file && (cert.file.startsWith('data:image') || cert.file.startsWith('http'));
    
    if (hasImage) {
      previewContent = `<img src="${cert.file}" alt="${cert.name}" class="cert-img" style="width:100%;height:100%;object-fit:cover;">`;
    } else {
      const icon = cert.icon || '🏅';
      const category = cert.category || 'CERTIFIED';
      const issuer = cert.issuer || 'Official Credential';
      previewContent = `
        <div class="cert-badge-wrapper">
          <div class="cert-badge-top">
            <span class="cert-live-dot"></span>
            <span class="cert-badge-cat">${category}</span>
          </div>
          <div class="cert-badge-ring">
            <span class="cert-badge-emoji">${icon}</span>
          </div>
          <div class="cert-badge-sub">${issuer}</div>
        </div>
      `;
    }

    const bgStyle = cert.bg ? `style="background:${cert.bg};"` : '';
    const issuerText = cert.issuer || 'Verified Credential';
    const certDate = cert.date || '2026';
    const safeTitle = (cert.name || 'Certificate').replace(/'/g, "\\'");
    
    let viewAttr = '';
    if (cert.file) {
      viewAttr = `onclick="window.openCertModal('${cert.file}', '${safeTitle}')"`;
    } else if (cert.link) {
      viewAttr = `onclick="window.open('${cert.link}', '_blank')"`;
    } else {
      viewAttr = `onclick="alert('Certificate Details:\\n\\nTitle: ${safeTitle}\\nIssuer: ${issuerText}\\nDate: ${certDate}\\nCategory: ${cert.category || 'General'}')"`;
    }

    const verifyBadge = cert.link 
      ? `<a href="${cert.link}" target="_blank" rel="noopener noreferrer" class="cert-verify-link" style="font-size:0.75rem; color:var(--accent-1); text-decoration:none; display:inline-flex; align-items:center; gap:0.25rem; font-weight:600;" onclick="event.stopPropagation()">Verify ↗</a>` 
      : '';

    return `
      <div class="cert-card cert-reveal stagger-${(idx % 5) + 1}" data-cert-id="${cert.id}" data-category="${cert.category || 'General'}">
        <div class="cert-preview" ${bgStyle}>
          ${previewContent}
          <div class="cert-overlay">
            <span class="cert-view-btn" ${viewAttr}>👁 View Certificate</span>
          </div>
        </div>
        <div class="cert-info">
          <div style="display:flex; justify-content:flex-end; align-items:center; margin-bottom:0.4rem;">
            <span class="cert-date">${certDate}</span>
          </div>
          <div class="cert-title">${cert.name}</div>
        </div>
      </div>
    `;
  }).join('');

  requestAnimationFrame(() => {
    grid.querySelectorAll('.cert-reveal').forEach((card, index) => {
      card.style.transitionDelay = `${index * 80}ms`;
      card.classList.add('active');
    });
  });

  if (window.initCertFilter) {
    window.initCertFilter();
  }
  if (window.initLightbox) {
    window.initLightbox();
  }
}

function certDataURLtoBlob(dataurl) {
  try {
    const arr = dataurl.split(',');
    if (arr.length < 2) return null;
    const mimeMatch = arr[0].match(/:(.*?);/);
    const mime = (mimeMatch && mimeMatch[1]) ? mimeMatch[1] : 'application/pdf';
    const bstr = atob(arr[1]);
    let n = bstr.length;
    const u8arr = new Uint8Array(n);
    while (n--) {
      u8arr[n] = bstr.charCodeAt(n);
    }
    return new Blob([u8arr], { type: mime });
  } catch (e) {
    return null;
  }
}

// Global modal opener for high-res Lightbox viewing (Image & PDF)
window.openCertModal = function(src, title) {
  if (!src) return;
  const lightbox = document.getElementById('lightbox');
  const imgContent = document.getElementById('lightbox-content');
  let iframeContent = document.getElementById('lightbox-iframe');

  if (!lightbox) return;

  if (!iframeContent) {
    iframeContent = document.createElement('iframe');
    iframeContent.id = 'lightbox-iframe';
    iframeContent.style.cssText = 'display:none; width:90vw; max-width:1050px; height:85vh; border-radius:12px; border:none; background:#fff;';
    lightbox.appendChild(iframeContent);
  }

  const isPdf = src.startsWith('data:application/pdf') || src.endsWith('.pdf');

  if (isPdf) {
    if (imgContent) imgContent.style.display = 'none';
    let targetUrl = src;
    if (src.startsWith('data:application/pdf')) {
      const blob = certDataURLtoBlob(src);
      if (blob) {
        targetUrl = URL.createObjectURL(blob);
      }
    }
    iframeContent.src = targetUrl;
    iframeContent.style.display = 'block';
  } else {
    if (iframeContent) iframeContent.style.display = 'none';
    if (imgContent) {
      imgContent.src = src;
      imgContent.alt = title || 'Certificate Preview';
      imgContent.style.display = 'block';
    }
  }

  lightbox.classList.add('open');
};


// =============================================
// RENDER UPLOADED VIDEOS
// =============================================
async function renderUploadedVideos() {
  const videos = await Storage.get('portfolio-videos');
  const grid = document.getElementById('videos-grid');
  if (!grid || videos.length === 0) return;

  videos.forEach(video => {
    if (document.querySelector(`[data-video-id="${video.id}"]`)) return;
    const card = document.createElement('div');
    card.className = 'video-card';
    card.setAttribute('data-video-id', video.id);
    card.innerHTML = `
      <div class="video-thumbnail">
        <div class="play-btn">▶</div>
      </div>
      <div class="video-info">
        <div class="video-title">${video.title}</div>
        <div class="video-desc">${video.description}</div>
      </div>
    `;
    card.querySelector('.video-thumbnail').addEventListener('click', () => {
      openVideoModal(video.embedUrl, video.title);
    });
    grid.appendChild(card);
  });
}

// =============================================
// RENDER UPLOADED RESUME
// =============================================
function applyResumeToDownloadLinks(resume) {
  try {
    const links = document.querySelectorAll('.resume-download-link');
    links.forEach(link => {
      if (link._resumeBlobUrl) {
        URL.revokeObjectURL(link._resumeBlobUrl);
        link._resumeBlobUrl = null;
      }
      if (resume && resume.file) {
        let href = resume.file;
        if (typeof href === 'string' && href.startsWith('data:')) {
          const blob = certDataURLtoBlob(href);
          if (blob) {
            href = URL.createObjectURL(blob);
            link._resumeBlobUrl = href;
          }
        }
        link.href = href;
        link.setAttribute('download', resume.name || 'resume.pdf');
        link.onclick = null;
      } else {
        link.href = 'javascript:void(0)';
        link.removeAttribute('download');
        link.onclick = (e) => {
          e.preventDefault();
          if (window.showToast) {
            window.showToast('No resume uploaded yet. Please upload a resume from the Admin Dashboard.', 'error');
          } else {
            alert('No resume uploaded yet. Please upload a resume from the Admin Dashboard.');
          }
        };
      }
    });
  } catch (e) {
    console.error("Error rendering resume:", e);
  }
}

async function renderUploadedResume(preloadedResume = null) {
  if (preloadedResume && preloadedResume.file) {
    applyResumeToDownloadLinks(preloadedResume);
    return;
  }

  const localResume = await getLocalResume();
  applyResumeToDownloadLinks(localResume);

  const resolvedResume = await getResume({ fetchCloud: true });
  const changed = (!localResume && resolvedResume)
    || (localResume && !resolvedResume)
    || (localResume && resolvedResume && (
      getResumeTimestamp(localResume) !== getResumeTimestamp(resolvedResume)
      || localResume.name !== resolvedResume.name
      || localResume.file !== resolvedResume.file
    ));
  if (changed) {
    applyResumeToDownloadLinks(resolvedResume);
  }
}

// =============================================
// VIDEO MODAL
// =============================================
function openVideoModal(embedUrl, title) {
  const existing = document.getElementById('video-modal');
  if (existing) existing.remove();

  const modal = document.createElement('div');
  modal.id = 'video-modal';
  modal.style.cssText = `
    position:fixed;inset:0;background:rgba(0,0,0,0.92);
    z-index:99999;display:flex;align-items:center;justify-content:flex-start;
    flex-direction:column;padding:2rem;gap:1rem;
  `;
  modal.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;
      width:100%;max-width:800px;color:white;">
      <h3 style="font-size:1.1rem;">${title}</h3>
      <span id="close-video-modal" style="font-size:2rem;cursor:pointer;line-height:1;">✕</span>
    </div>
    <iframe src="${embedUrl}" width="100%" style="max-width:800px;height:450px;border-radius:12px;border:none;" allowfullscreen></iframe>
  `;
  document.body.appendChild(modal);
  modal.querySelector('#close-video-modal').addEventListener('click', () => modal.remove());
  modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });
}

// =============================================
// DRAG & DROP SETUP (for portfolio sections)
// =============================================
function initDragDrop(dropZoneId, onFileDrop) {
  const zone = document.getElementById(dropZoneId);
  if (!zone) return;

  zone.addEventListener('dragover', (e) => {
    e.preventDefault();
    zone.classList.add('drag-over');
  });
  zone.addEventListener('dragleave', () => zone.classList.remove('drag-over'));
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    zone.classList.remove('drag-over');
    const files = Array.from(e.dataTransfer.files);
    onFileDrop(files);
  });
  zone.addEventListener('click', () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = 'image/*,application/pdf,video/*';
    input.addEventListener('change', (e) => onFileDrop(Array.from(e.target.files)));
    input.click();
  });
}

// =============================================
// PROJECTS MANAGEMENT
// =============================================
const DEFAULT_PROJECTS = [
  {
    id: 'property-nest-featured',
    title: 'PropertyNest — Real Estate Listing Platform',
    desc: 'PropertyNest is a responsive real-estate listing platform that allows users to browse, search, filter and sort property listings, view detailed property information and submit buyer enquiries. Sellers and agents can also publish new property listings. The project includes a Node.js JSON API, SQLite database storage, server-side validation and automated API testing.',
    tech: 'HTML5, CSS3, JavaScript, Node.js, SQLite, REST API, GitHub Pages',
    github: 'https://github.com/vereshwarapu/property-nest',
    demo: '#',
    icon: '💻'
  }
];

async function getProjects() {
  let local = [];
  const hasInit = localStorage.getItem('portfolio-projects-init');
  const deletedSet = await getDeletedIds('portfolio-projects');
  try {
    const stored = await Storage.get('portfolio-projects');
    if (stored && Array.isArray(stored)) {
      local = stored;
    } else {
      local = JSON.parse(localStorage.getItem('portfolio-projects')) || [];
    }

    // Only seed local defaults if database is not present and storage was never initialized
    if (!db && (!local || local.length === 0) && !hasInit && localStorage.getItem('portfolio-projects') === null) {
      const initialProjects = DEFAULT_PROJECTS.filter(p => !deletedSet.has(String(p.id)));
      if (initialProjects.length > 0) {
        await Storage.set('portfolio-projects', initialProjects);
        local = initialProjects;
      }
      localStorage.setItem('portfolio-projects-init', 'true');
    } else {
      localStorage.setItem('portfolio-projects-init', 'true');
    }
  } catch (e) { local = []; }

  return (local || []).filter(p => p && p.id && !deletedSet.has(String(p.id)));
}

async function renderProjects() {
  const projects = await getProjects();
  const grid = document.querySelector('.projects-grid');
  if (!grid) return;

  if (!projects || projects.length === 0) {
    grid.innerHTML = `
      <div style="grid-column: 1 / -1; text-align: center; padding: 3.5rem 2rem; background: var(--color-surface-container, #ffffff); border: 1px dashed var(--color-border-subtle, #e2ddd3); border-radius: 20px; max-width: 580px; margin: 0 auto;">
        <div style="font-size: 3rem; margin-bottom: 0.8rem;">💻</div>
        <h3 style="color: var(--color-text-primary, #0a0a0a); font-size: 1.2rem; font-weight: 700; margin-bottom: 0.5rem;">No Projects Added Yet</h3>
        <p style="color: var(--color-text-secondary, #666666); font-size: 0.9rem; line-height: 1.6; margin: 0 auto 1.5rem; max-width: 420px;">Add your featured projects in the Admin Panel to showcase them here.</p>
        <a href="admin/admin.html" class="project-link link-demo" style="display: inline-flex; align-items: center; gap: 0.5rem;">
          ⚙ Add Projects in Admin
        </a>
      </div>
    `;
    return;
  }

  grid.innerHTML = projects.map(p => {
    const tagsHtml = (p.tech || p.tags || '').split(',')
      .map(t => t.trim())
      .filter(t => t)
      .map(t => `<span class="project-tag">${t}</span>`)
      .join('');

    const githubLink = p.github ? `<a href="${p.github}" class="project-link link-github" target="_blank">🐙 GitHub</a>` : '';
    const demoLink = p.demo ? `<a href="${p.demo}" class="project-link link-demo" target="_blank">🚀 Live Demo</a>` : '';

    return `
      <div class="project-card" data-project-id="${p.id}">
        <div class="project-image-placeholder">${p.icon || '💻'}</div>
        <div class="project-content">
          <div class="project-tags">
            ${tagsHtml}
          </div>
          <h3 class="project-title">${p.title}</h3>
          <p class="project-description">${p.desc || p.description || ''}</p>
          <div class="project-links">
            ${githubLink}
            ${demoLink}
          </div>
        </div>
      </div>
    `;
  }).join('');

  if (window.initTiltCards) {
    window.initTiltCards();
  }
}

// =============================================
// REALTIME FIRESTORE LISTENERS FOR CROSS-DEVICE SYNC
// =============================================
function initFirestoreListeners() {
  if (!db || window.__firestoreListenersInitialized) return;
  window.__firestoreListenersInitialized = true;

  const collections = ['portfolio-certs', 'portfolio-projects', 'portfolio-videos', 'portfolio-messages'];
  collections.forEach(key => {
    try {
      db.collection(key).onSnapshot(async snapshot => {
        const deletedSet = await getDeletedIds(key);

        // Clean up any deleted docs still returning from Firestore
        for (const doc of snapshot.docs) {
          if (deletedSet.has(String(doc.id))) {
            db.collection(key).doc(doc.id).delete().catch(() => {});
          }
        }

        const firestoreDocs = snapshot.docs
          .filter(doc => !deletedSet.has(String(doc.id)))
          .map(doc => ({ id: doc.id, ...doc.data() }));

        await IDB.set(key, firestoreDocs);
        try { localStorage.setItem(key, JSON.stringify(firestoreDocs)); } catch (e) {}
        triggerGlobalReRender();
      }, err => {
        console.warn(`Firestore onSnapshot warning for ${key}:`, err);
      });
    } catch (e) {
      console.warn(`Firestore listener setup error for ${key}:`, e);
    }
  });

  try {
    db.collection(RESUME_KEY).doc(FIRESTORE_RESUME_DOC).onSnapshot(async doc => {
      if (doc.exists) {
        const cloudResume = await reassembleResumeDoc(doc.data());
        if (!cloudResume) return;
        if (isResumeBlockedByTombstone(cloudResume)) {
          deleteResumeFromFirestore().catch(() => {});
          return;
        }
        const localResume = await getLocalResume();
        const cloudTime = getResumeTimestamp(cloudResume);
        const localTime = getResumeTimestamp(localResume);
        if (localResume && localTime > cloudTime) {
          return;
        }
        const isSame = localResume
          && localResume.name === cloudResume.name
          && localTime === cloudTime
          && localResume.file === cloudResume.file;
        if (!isSame) {
          await saveResumeLocally(cloudResume);
          applyResumeToDownloadLinks(cloudResume);
          if (typeof window.renderAdminResume === 'function') await window.renderAdminResume();
          if (typeof window.updateStats === 'function') await window.updateStats();
        }
      } else {
        const localResume = await getLocalResume();
        if (localResume && localResume.syncedToCloud === false) {
          return;
        }
        await clearResumeLocally();
        applyResumeToDownloadLinks(null);
        if (typeof window.renderAdminResume === 'function') await window.renderAdminResume();
        if (typeof window.updateStats === 'function') await window.updateStats();
      }
    });
  } catch (e) {}
}

async function syncAllToCloud() {
  if (!db) return false;
  try {
    const keys = ['portfolio-certs', 'portfolio-projects', 'portfolio-videos', 'portfolio-messages'];
    for (const key of keys) {
      const data = await Storage.get(key);
      for (const item of data) {
        if (item && item.id) {
          await db.collection(key).doc(String(item.id)).set(item);
        }
      }
    }
    const localResume = await getLocalResume();
    if (localResume && localResume.file) {
      const synced = await saveResumeToFirestore(localResume);
      if (synced) {
        localResume.syncedToCloud = true;
        await saveResumeLocally(localResume);
      }
    }
    return true;
  } catch (err) {
    console.warn("syncAllToCloud error:", err);
    return false;
  }
}

// =============================================
// INIT ON PAGE LOAD
// =============================================
document.addEventListener('DOMContentLoaded', () => {
  initFirestoreListeners();
  renderUploadedCerts();
  renderUploadedVideos();
  renderUploadedResume();
  renderProjects();
});

window.dispatchStorageChange = dispatchStorageChange;
window.triggerGlobalReRender = triggerGlobalReRender;

// Export for admin
window.PortfolioUpload = {
  addCertificate, handleCertUpload, handleResumeUpload, getResume, addVideoEmbed,
  renderUploadedCerts, renderUploadedVideos, renderUploadedResume,
  renderProjects, getProjects, DEFAULT_PROJECTS,
  getCerts, DEFAULT_CERTS, compressImage, dispatchStorageChange, triggerGlobalReRender,
  Storage, openVideoModal, db, syncAllToCloud
};
