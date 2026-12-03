const DATABASE_NAME = 'national-survey-offline-drafts'
const STORE_NAME = 'drafts'
const KEY_DERIVATION_ITERATIONS = 310000
const pendingSaves = new Map()

function openDraftDatabase() {
  if (!globalThis.indexedDB) {
    throw new Error('This browser does not support protected offline drafts.')
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE_NAME, { keyPath: 'id' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(new Error('Could not open protected offline draft storage.'))
  })
}

async function getDraftRecord(id) {
  const database = await openDraftDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readonly')
    const request = transaction.objectStore(STORE_NAME).get(id)
    request.onsuccess = () => resolve(request.result ?? null)
    request.onerror = () => reject(new Error('Could not read the protected offline draft.'))
    transaction.oncomplete = () => database.close()
    transaction.onerror = () => {
      database.close()
      reject(new Error('Could not read the protected offline draft.'))
    }
  })
}

async function writeDraftRecord(record) {
  const database = await openDraftDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    transaction.objectStore(STORE_NAME).put(record)
    transaction.oncomplete = () => {
      database.close()
      resolve()
    }
    transaction.onerror = () => {
      database.close()
      reject(new Error('Could not save the protected offline draft.'))
    }
    transaction.onabort = () => {
      database.close()
      reject(new Error('Could not save the protected offline draft.'))
    }
  })
}

async function deriveEncryptionKey(passphrase, salt) {
  if (!globalThis.crypto?.subtle) {
    throw new Error('Secure browser cryptography is unavailable; offline drafts cannot be protected.')
  }
  if (typeof passphrase !== 'string' || passphrase.length < 12) {
    throw new Error('Use an offline passphrase with at least 12 characters.')
  }

  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  )
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: KEY_DERIVATION_ITERATIONS,
      hash: 'SHA-256',
    },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

export async function createOfflineEncryptionContext(passphrase) {
  if (!globalThis.crypto?.getRandomValues) {
    throw new Error('Secure browser cryptography is unavailable; offline drafts cannot be protected.')
  }
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const key = await deriveEncryptionKey(passphrase, salt)
  return { key, salt }
}

export function saveOfflineDraft(id, draft, context) {
  const previousSave = pendingSaves.get(id) ?? Promise.resolve()
  const currentSave = previousSave.catch(() => undefined).then(async () => {
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const plaintext = new TextEncoder().encode(JSON.stringify(draft))
    const ciphertext = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      context.key,
      plaintext,
    )
    await writeDraftRecord({
      id,
      salt: context.salt,
      iv,
      ciphertext,
      savedAt: new Date().toISOString(),
    })
  })
  pendingSaves.set(id, currentSave)
  return currentSave.finally(() => {
    if (pendingSaves.get(id) === currentSave) pendingSaves.delete(id)
  })
}

export async function loadOfflineDraft(id, passphrase) {
  const record = await getDraftRecord(id)
  if (!record) return null

  const context = {
    salt: new Uint8Array(record.salt),
    key: await deriveEncryptionKey(passphrase, new Uint8Array(record.salt)),
  }

  try {
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(record.iv) },
      context.key,
      record.ciphertext,
    )
    return {
      draft: JSON.parse(new TextDecoder().decode(plaintext)),
      context,
    }
  } catch {
    throw new Error('The offline passphrase is incorrect or the protected draft is damaged.')
  }
}

export async function hasOfflineDraft(id) {
  return Boolean(await getDraftRecord(id))
}

export async function listOfflineDraftsForUser(userId) {
  const database = await openDraftDatabase()
  const records = await new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readonly')
    const request = transaction.objectStore(STORE_NAME).getAll()
    request.onsuccess = () => resolve(request.result ?? [])
    request.onerror = () => reject(new Error('Could not list protected offline drafts.'))
    transaction.oncomplete = () => database.close()
    transaction.onerror = () => {
      database.close()
      reject(new Error('Could not list protected offline drafts.'))
    }
  })
  const prefix = `user:${userId}:interview:`
  return records
    .filter((record) => record.id.startsWith(prefix))
    .map((record) => ({
      interviewId: record.id.slice(prefix.length),
      savedAt: record.savedAt,
    }))
}

export async function deleteOfflineDraft(id) {
  await pendingSaves.get(id)?.catch(() => undefined)
  const database = await openDraftDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    transaction.objectStore(STORE_NAME).delete(id)
    transaction.oncomplete = () => {
      database.close()
      resolve()
    }
    transaction.onerror = () => {
      database.close()
      reject(new Error('Could not remove the protected offline draft.'))
    }
    transaction.onabort = () => {
      database.close()
      reject(new Error('Could not remove the protected offline draft.'))
    }
  })
}
