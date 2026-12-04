"use client"

import type {
  WorkspaceSettings,
  WorkspaceSettingsPatch,
} from "../../shared/api/workspaces"
import { useVocabulary } from "../../shared/lib/vocabulary"
import { SettingRow, SettingSwitch } from "./SettingSwitch"

const TITLE = "ИИ-ответы по видео клуба"

// «Спросить ИИ по видео клуба» in the members' app (Видео → Поиск). Off by
// default; shown only while it can work — the platform has an AI model and
// the club's videos are on.
export function VideoAnswersToggle({
  settings,
  saving,
  onSave,
}: {
  settings: WorkspaceSettings
  saving: boolean
  onSave: (patch: WorkspaceSettingsPatch) => void
}) {
  const coaches = useVocabulary().coach.nomPl
  if (!settings.aiConfigured || !settings.videosEnabled) return null
  return (
    <div className="mt-4 rounded-xl border border-border bg-card p-5">
      <ul>
        <SettingRow
          title={TITLE}
          description={`Ученики и ${coaches} смогут спросить ИИ своими словами и получить ответ со ссылками на моменты видео клуба; поставщику ИИ-сервиса (третьему лицу, обычно за пределами России) уходят вопрос (телефоны и e-mail из него убираются) и отрывки видео клуба — названия и то, что в них говорится.`}
        >
          <SettingSwitch
            checked={settings.videoAnswersEnabled}
            disabled={saving}
            label={TITLE}
            onChange={(next) => onSave({ videoAnswersEnabled: next })}
          />
        </SettingRow>
      </ul>
    </div>
  )
}
