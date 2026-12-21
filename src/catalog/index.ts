import type { Catalog } from '../domain/catalog';
import type { ConsumerType } from '../domain/model';
import breakers from './breakers.json';
import cableTypes from './cableTypes.json';
import connectors from './connectors.json';
import consumerTypes from './consumerTypes.json';
import defaults from './defaults.json';
import furnitureTypes from './furnitureTypes.json';
import legacyConsumerTypes from './legacyConsumerTypes.json';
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
  furnitureTypes,
} as Catalog;

/** Example consumer types used to seed an empty library (approximate values, editable). */
export const exampleConsumerTypes: ConsumerType[] = consumerTypes;

/** Example types of earlier versions, to replace them in stored libraries if unchanged. */
export const legacyExampleConsumerTypes: ConsumerType[] = legacyConsumerTypes;
