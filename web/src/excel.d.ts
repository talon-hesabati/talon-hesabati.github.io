export type ExcelEvent = {
  direction: 'in' | 'out'
  happened_at: string
  talon_id: number
  chat_jid: string | null
  chat_name: string | null
  plate: string | null
  talon_no: string | null
  car_year: number | null
}
export type LedgerSide = { contact: string; plate: string; year: number | null }
export function dayLong(day: string): string
export function cleanName(name: string | null): string
export function contactLabel(jid: string | null, name: string | null): string
export function ledger(events: ExcelEvent[]): [LedgerSide | null, LedgerSide | null][]
export function buildXlsx(days: { day: string; events: ExcelEvent[] }[]): Uint8Array
