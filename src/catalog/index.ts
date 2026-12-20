import type { Catalog } from '../domain/catalog';
import breakers from './breakers.json';
import cableTypes from './cableTypes.json';
import connectors from './connectors.json';
import defaults from './defaults.json';
import settings from './settings.json';
import standardLengths from './standardLengths.json';

/**
 * Default catalog assembled from the JSON data files. Values are approximate and editable;
 * JSON literal types are widened, hence the cast (integrity is covered by tests).
 */
export const defaultCatalog = {
  connectors,
  cableTypes,
  breakers,
  standardLengths,
  settings,
  defaults,
} as Catalog;
