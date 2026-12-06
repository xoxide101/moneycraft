// The HTTP command API loads every entity into the engine's collection names.
// This check catches a new entity that was added without a mapping, which would
// otherwise fail only when a command needed that table at runtime.

import { ENTITY_NAMES } from '../../server/entities.js';
import { COLLECTIONS } from '../../server/routes/command.js';

export default async function httpCommandChecks(check) {
  check(
    'http command: every entity has a collection name',
    ENTITY_NAMES.every((entity) => typeof COLLECTIONS[entity] === 'string' && COLLECTIONS[entity]),
    ENTITY_NAMES.filter((entity) => !COLLECTIONS[entity]).join(', '),
  );
  check(
    'http command: no collection names are left over',
    Object.keys(COLLECTIONS).every((entity) => ENTITY_NAMES.includes(entity)),
    Object.keys(COLLECTIONS).filter((entity) => !ENTITY_NAMES.includes(entity)).join(', '),
  );
  check(
    'http command: collection names are unique',
    new Set(Object.values(COLLECTIONS)).size === Object.keys(COLLECTIONS).length,
  );
}
