import { briefLanguage } from '../core/brief-language';
import type { ModelErrorCode } from '../core/model-error';

const messages: Record<'en' | 'ru', Record<ModelErrorCode, string>> = {
  en: {
    output_truncated: 'The brief exceeded the output limit. Increase Max output tokens or turn off some sources.',
    no_api_key: 'No API key configured. Showing the collected items.',
    unknown_provider: 'The selected model provider is unavailable.',
    destination_unconfirmed: 'Confirm model sharing in Settings to use this API destination. Your saved key is still available.',
    permission_denied: 'Model sharing permissions or settings changed. Check Settings and try again.',
    model_timeout: 'The AI model timed out. Showing the collected items.',
    model_unreachable: 'The provider could not be reached. Check the API address and your connection.',
    model_unauthorized: 'The provider denied access. Check the API key and model permissions.',
    model_rate_limited: 'The provider is limiting requests. Try again later.',
    invalid_model_response: 'The model returned an invalid brief. Showing the collected items.',
    model_failed: 'The model request failed. Check the provider settings and try again.',
  },
  ru: {
    output_truncated: 'Сводка не поместилась в лимит ответа. Увеличьте Max output tokens в настройках или отключите часть источников.',
    no_api_key: 'Ключ API не указан. Показываем собранные данные.',
    unknown_provider: 'Выбранный провайдер модели недоступен.',
    destination_unconfirmed: 'Подтвердите отправку данных этому API в настройках. Сохранённый ключ доступен.',
    permission_denied: 'Разрешения или настройки модели изменились. Проверьте настройки и попробуйте ещё раз.',
    model_timeout: 'Модель не ответила вовремя. Показываем собранные данные.',
    model_unreachable: 'Не удалось связаться с провайдером. Проверьте адрес API и подключение к сети.',
    model_unauthorized: 'Провайдер отклонил запрос. Проверьте ключ API и доступ к модели.',
    model_rate_limited: 'Провайдер ограничил частоту запросов. Попробуйте позже.',
    invalid_model_response: 'Модель вернула сводку в неподдерживаемом формате. Показываем собранные данные.',
    model_failed: 'Не удалось получить ответ модели. Проверьте настройки провайдера и попробуйте ещё раз.',
  },
};

export function modelErrorMessage(code: string, language?: string): string {
  const localized = messages[briefLanguage(language) === 'ru' ? 'ru' : 'en'];
  return Object.hasOwn(localized, code) ? localized[code as ModelErrorCode] : code;
}
