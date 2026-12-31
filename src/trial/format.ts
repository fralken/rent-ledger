const time = new Intl.DateTimeFormat('it', { hour: '2-digit', minute: '2-digit' })
const dateTime = new Intl.DateTimeFormat('it', { dateStyle: 'short', timeStyle: 'short' })

export const formatTime = (value: number) => time.format(value)
export const formatDateTime = (iso: string) => dateTime.format(new Date(iso))
