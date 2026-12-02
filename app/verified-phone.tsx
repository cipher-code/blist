'use client';
import {BadgeCheck} from 'lucide-react';
import {useI18n} from './i18n';
export function VerifiedPhone({phone,verified}:{phone:string,verified?:unknown}){const {t}=useI18n();return <span className="verified-phone"><bdi>{phone?.startsWith('+')?phone:'+'+phone}</bdi>{!!verified&&<span className="phone-proof" role="img" aria-label={t('Телефон подтверждён')} title={t('Телефон подтверждён')}><BadgeCheck aria-hidden="true"/></span>}</span>}
