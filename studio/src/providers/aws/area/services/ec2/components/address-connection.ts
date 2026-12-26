import { useEffect, useState, useSyncExternalStore } from 'react';

import type { AreaConnection } from '../../../components/emulator-line';

// The flash keeps the elements it was given, with the props they had when the change was answered. What it says of a
// later read needs the connection as it is by then, so the page publishes it here.

export interface AddressConnection {
  get: () => AreaConnection;
  set: (connection: AreaConnection) => void;
  subscribe: (listener: () => void) => () => void;
}

function createAddressConnection(first: AreaConnection): AddressConnection {
  let current = first;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    set: (connection) => {
      if (connection === current) return;
      current = connection;
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** The page's connection, for the elements it hands to the flash. */
export function useAddressConnection(connection: AreaConnection): AddressConnection {
  const [source] = useState(() => createAddressConnection(connection));
  useEffect(() => {
    source.set(connection);
  }, [source, connection]);
  return source;
}

/** The connection as the page last had it. */
export function useCurrentConnection(source: AddressConnection): AreaConnection {
  return useSyncExternalStore(source.subscribe, source.get);
}
