import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { ThemeKey } from '@/api/types'
import { THEME_KEYS } from '@/components/meeting/themes'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, Textarea } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { formatClock } from '@/lib/format'

const NO_THEME = 'none'

/**
 * Ajout manuel pendant l'enregistrement : une note (« Ajouter une note »)
 * ou un bloc complet (« + Bloc »), écrans 05 et 07. Il est daté au moment de l'ouverture.
 */
export function AddBlockDialog({
  kind,
  atSec,
  onSubmit,
  onClose,
}: {
  kind: 'note' | 'block'
  atSec: number
  onSubmit: (value: { text: string; theme?: ThemeKey }) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [text, setText] = useState('')
  const [theme, setTheme] = useState<string>(NO_THEME)
  const [error, setError] = useState<string>()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!text.trim()) {
      setError(t('live.add.required'))
      return
    }
    onSubmit({ text: text.trim(), theme: theme === NO_THEME ? undefined : (theme as ThemeKey) })
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent closeLabel={t('common.close')}>
        <form onSubmit={submit} noValidate className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>{t(`live.add.${kind}Title`)}</DialogTitle>
            <DialogDescription>{t('live.add.text', { time: formatClock(atSec) })}</DialogDescription>
          </DialogHeader>

          <Field id="live-add-text" label={t('live.add.label')} error={error}>
            <Textarea
              rows={4}
              value={text}
              onChange={(e) => {
                setText(e.target.value)
                setError(undefined)
              }}
              autoFocus
            />
          </Field>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="live-add-theme">{t('live.add.theme')}</Label>
            <Select value={theme} onValueChange={setTheme}>
              <SelectTrigger id="live-add-theme">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_THEME}>{t('live.add.noTheme')}</SelectItem>
                {THEME_KEYS.map((k) => (
                  <SelectItem key={k} value={k}>
                    {t(`themes.${k}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <DialogFooter>
            <Button variant="secondary" onClick={onClose}>
              {t('live.add.cancel')}
            </Button>
            <Button type="submit">{t('live.add.save')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
