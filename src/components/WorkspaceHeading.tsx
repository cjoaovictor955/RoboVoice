import { AudioLines, AudioWaveform, ContactRound, History, MessagesSquare } from 'lucide-react';
import type { ReactNode } from 'react';
import type { AppTab } from '../types';

export const WORKSPACES = {
  studio: { label: 'Estúdio', Icon: AudioLines },
  chat: { label: 'Conversa', Icon: MessagesSquare },
  profiles: { label: 'Perfis', Icon: ContactRound },
  history: { label: 'Histórico', Icon: History },
  lab: { label: 'Fonemas', Icon: AudioWaveform },
} as const satisfies Record<AppTab, { label: string; Icon: typeof History }>;

export function WorkspaceHeading({
  section,
  title,
  description,
}: {
  section: AppTab;
  title: ReactNode;
  description: string;
}) {
  const { Icon } = WORKSPACES[section];
  return (
    <div className="rv-workspace-heading flex min-w-0 items-center gap-3.5" data-workspace={section}>
      <span className="rv-workspace-symbol grid h-11 w-11 shrink-0 place-items-center rounded-[0.9rem]" aria-hidden="true">
        <Icon size={21} strokeWidth={1.8} />
      </span>
      <div className="min-w-0">
        <h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold leading-tight tracking-tight text-white sm:text-xl">{title}</h2>
        <p className="mt-1 text-xs leading-relaxed text-slate-400">{description}</p>
      </div>
    </div>
  );
}
