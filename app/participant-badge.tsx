 'use client';
import {BadgeCheck} from 'lucide-react';
import {useI18n} from './i18n';
export function ParticipantBadge(){const {t}=useI18n();return <span className="participant-badge" title={t('50 поисков в день и 2 срочных публикации за 7 дней.')}><BadgeCheck aria-hidden="true"/><span>{t('Активный участник')}</span></span>}
