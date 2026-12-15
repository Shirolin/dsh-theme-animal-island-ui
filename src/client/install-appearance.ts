import type { SlotRegistryLike } from './context.ts'
import { AppearanceTab } from './components/appearance-tab.tsx'
import type { InstalledSkin } from './install.ts'

const APPEARANCE_TAB_ID = 'animal-island-appearance'

function tabLabel(): string {
  return typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('zh') ? '动森外观' : 'Island appearance'
}

/**
 * Register the per-client appearance preference as a top-level Settings section.
 *
 * `settings.section` is the public list slot shared across DSH 0.2.x and 0.3.0+
 * (DSH 0.3.0 removed `settings.plugins.tab` and automatically links plugin detail
 * pages to a bundle's `settings.section` entry). `slots.inject` defers registration
 * until the settings shell mounts. Preferences live in localStorage because this is
 * a per-device visual choice, not a Host-owned setting.
 */
export function registerAppearanceTab(slots: SlotRegistryLike, installedSkin: InstalledSkin): () => void {
  return slots.inject('settings.section', () =>
    slots.register(
      {
        name: 'settings.section',
        id: APPEARANCE_TAB_ID,
        order: 40,
        label: tabLabel,
        inject: () => ({ appearance: installedSkin.appearance }),
      },
      AppearanceTab,
    ),
  )
}
