const DATABASE_NAME = 'robovoice-audio-history';
const DATABASE_VERSION = 1;
const STORE_NAME = 'audio';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('O armazenamento de áudio do navegador não está disponível.'));
      return;
    }

    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) database.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Não foi possível abrir o histórico de áudio.'));
  });
}

async function runTransaction<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, mode);
      const request = action(transaction.objectStore(STORE_NAME));
      let requestSucceeded = false;
      let requestResult: T;
      request.onsuccess = () => {
        requestSucceeded = true;
        requestResult = request.result;
      };
      request.onerror = () => reject(request.error || new Error('Falha ao acessar o histórico de áudio.'));
      transaction.oncomplete = () => {
        if (requestSucceeded) resolve(requestResult);
        else reject(new Error('A operação de áudio terminou sem confirmar o resultado.'));
      };
      transaction.onerror = () => reject(transaction.error || new Error('Falha ao confirmar a operação de áudio.'));
      transaction.onabort = () => reject(transaction.error || new Error('A operação de áudio foi cancelada.'));
    });
  } finally {
    database.close();
  }
}

export async function saveHistoryAudio(id: string, audio: Blob): Promise<void> {
  await runTransaction('readwrite', (store) => store.put(audio, id));
}

export async function loadHistoryAudio(id: string): Promise<Blob | null> {
  const result = await runTransaction<Blob | undefined>('readonly', (store) => store.get(id));
  return result instanceof Blob ? result : null;
}

export async function deleteHistoryAudio(id: string): Promise<void> {
  await runTransaction('readwrite', (store) => store.delete(id));
}

export async function clearHistoryAudio(): Promise<void> {
  await runTransaction('readwrite', (store) => store.clear());
}
