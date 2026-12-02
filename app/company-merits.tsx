'use client';
import {CompanyAwards} from './company-awards';
import {useI18n} from './i18n';
export function CompanyMerits({company}:{company:Record<string,any>}){const {t}=useI18n(),points=Number(company.contributions??company.contribution_count)||0;return <div className="admin-company-merits"><CompanyAwards points={points} firstPublication={!!company.first_publication} earnedOnly/><span>{t('Баллы вклада:')} <strong>{points}</strong></span></div>}
