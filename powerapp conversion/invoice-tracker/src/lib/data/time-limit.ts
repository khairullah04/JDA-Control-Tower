// When the database can't be reached, Firestore keeps retrying quietly and a page would wait forever.
// Every read goes through this, so it gives up after `ms` with an error the page can explain.
export class DatabaseUnavailable extends Error {}

export async function withTimeLimit<T>(work: Promise<T>, ms = 8000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new DatabaseUnavailable(`The database did not answer within ${ms / 1000} s.`)), ms);
  });
  try {
    return await Promise.race([work, limit]);
  } finally {
    clearTimeout(timer);
  }
}
