// Bible search's filters, kept while the app runs so Search reopens as it was left (not saved across launches).
import { defaultFilters, type SearchFilters } from './data/searchFilters'

export const search = $state<{ filters: SearchFilters }>({ filters: defaultFilters() })
