export function createInnertubeSession({ create }) {
  let currentPromise = null;
  let currentInstance = null;

  function get() {
    if (!currentPromise) {
      const promise = Promise.resolve()
        .then(() => create())
        .then(
          (instance) => {
            if (currentPromise === promise) currentInstance = instance;
            return instance;
          },
          (error) => {
            if (currentPromise === promise) {
              currentPromise = null;
              currentInstance = null;
            }
            throw error;
          },
        );
      currentPromise = promise;
    }

    return currentPromise;
  }

  function invalidate(instance) {
    if (instance !== null && currentInstance === instance) {
      currentPromise = null;
      currentInstance = null;
      return true;
    }
    return false;
  }

  return { get, invalidate };
}
