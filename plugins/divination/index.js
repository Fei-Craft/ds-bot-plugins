// The host half of the plugin.
//
// Everything the app does runs in the sidebar UI (`ui/`), which the desktop app loads
// through this package's `dsBot.ui` entry. A DSH bundle still needs a plugin row to be
// installed and enabled, so this entry exists and deliberately does nothing.
export const name = 'ds-bot-plugin-divination'
export const inject = []

export function apply() {}
