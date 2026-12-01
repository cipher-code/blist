 'use client';
import {BadgeCheck} from 'lucide-react';
import {participantLevels} from '../lib/participant-levels.mjs';
import {useI18n} from './i18n';
export function ParticipantBadge({tier}:{tier?:string}){const {t}=useI18n(),level=participantLevels.find(l=>l.id===tier);if(!level)return null;return <span className={'participant-badge tier-'+level.id} title={t('Автоматический уровень за добавленных работников')}><BadgeCheck aria-hidden="true"/><span>{t(level.label)}</span></span>}
