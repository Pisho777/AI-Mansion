import { useMansionStore } from '../store/useMansionStore';
import { getLocaleMessages, type TranslationDictionary } from './messages';
import type { SupportedLocale } from '@shared/types';

export function useTranslation(): {
  locale: SupportedLocale;
  t: TranslationDictionary;
} {
  const locale = useMansionStore(s => s.preferences?.language ?? 'pt-BR');
  return {
    locale,
    t: getLocaleMessages(locale),
  };
}
