/** Platform-aware label of the main modifier key. */
export const MOD_KEY =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

export const SHORTCUTS: { keys: string; action: string }[] = [
  { keys: `${MOD_KEY} + Z`, action: 'Zpět' },
  { keys: `${MOD_KEY} + Shift + Z, ${MOD_KEY} + Y`, action: 'Znovu' },
  { keys: `${MOD_KEY} + S`, action: 'Uložit projekt do souboru' },
  { keys: `${MOD_KEY} + D`, action: 'Duplikovat vybraný prvek' },
  { keys: 'Delete, Backspace', action: 'Smazat vybraný prvek nebo kabel' },
  { keys: 'Esc', action: 'Zrušit kreslení, ukončit nástroj' },
  { keys: 'Enter', action: 'Potvrdit výřez (v režimu Výřez)' },
  { keys: 'H', action: 'Posun' },
  { keys: '1 / 2 / 3 / 4', action: 'Umístit přípojku / rozvaděč / spotřebič / lištu' },
  { keys: 'K', action: 'Kreslit kabel' },
  { keys: 'Z', action: 'Zdi a průchody pro vedení kabelů' },
  { keys: 'F', action: 'Přizpůsobit zobrazení' },
  { keys: 'Kolečko myši', action: 'Přiblížit / oddálit' },
  { keys: 'Dvojklik na kabel', action: 'Přidat / odebrat lomový bod' },
  { keys: 'Pravé tlačítko', action: 'Nabídka prvku (upravit tento kus, duplikovat, smazat)' },
  { keys: '?', action: 'Tato nápověda' },
];
