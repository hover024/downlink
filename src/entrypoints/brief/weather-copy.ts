import type { weatherAppearance } from '../../core/weather-forecast';

type WeatherCondition = ReturnType<typeof weatherAppearance>['label'];

interface WeatherCopy {
  today: string;
  high: string;
  low: string;
  rain: string;
  wind: string;
  hourly: string;
  now: string;
  conditions: Record<WeatherCondition, string>;
}

const copy: Partial<Record<string, WeatherCopy>> = {
  en: {
    today: 'Today’s weather', high: 'High', low: 'Low', rain: 'Chance of rain', wind: 'Wind', hourly: 'Hourly forecast', now: 'Now',
    conditions: {
      'Clear sky': 'Clear sky', 'Partly cloudy': 'Partly cloudy', Fog: 'Fog', Snow: 'Snow',
      Thunderstorms: 'Thunderstorms', 'Rain or drizzle': 'Rain or drizzle', Overcast: 'Overcast', 'Daily forecast': 'Daily forecast',
    },
  },
  ru: {
    today: 'Погода сегодня', high: 'Максимум', low: 'Минимум', rain: 'Вероятность дождя', wind: 'Ветер',
    hourly: 'Погода по часам', now: 'Сейчас',
    conditions: {
      'Clear sky': 'Ясно', 'Partly cloudy': 'Переменная облачность', Fog: 'Туман', Snow: 'Снег',
      Thunderstorms: 'Гроза', 'Rain or drizzle': 'Дождь или морось', Overcast: 'Пасмурно', 'Daily forecast': 'Прогноз на день',
    },
  },
  pl: {
    today: 'Pogoda na dziś', high: 'Maksimum', low: 'Minimum', rain: 'Szansa na deszcz', wind: 'Wiatr',
    hourly: 'Prognoza godzinowa', now: 'Teraz',
    conditions: {
      'Clear sky': 'Bezchmurnie', 'Partly cloudy': 'Częściowe zachmurzenie', Fog: 'Mgła', Snow: 'Śnieg',
      Thunderstorms: 'Burze', 'Rain or drizzle': 'Deszcz lub mżawka', Overcast: 'Pochmurno', 'Daily forecast': 'Prognoza na dziś',
    },
  },
  uk: {
    today: 'Погода сьогодні', high: 'Максимум', low: 'Мінімум', rain: 'Ймовірність дощу', wind: 'Вітер',
    hourly: 'Погода за годинами', now: 'Зараз',
    conditions: {
      'Clear sky': 'Ясно', 'Partly cloudy': 'Мінлива хмарність', Fog: 'Туман', Snow: 'Сніг',
      Thunderstorms: 'Гроза', 'Rain or drizzle': 'Дощ або мряка', Overcast: 'Хмарно', 'Daily forecast': 'Прогноз на день',
    },
  },
  de: {
    today: 'Wetter heute', high: 'Höchstwert', low: 'Tiefstwert', rain: 'Regenwahrscheinlichkeit', wind: 'Wind',
    hourly: 'Stündliche Vorhersage', now: 'Jetzt',
    conditions: {
      'Clear sky': 'Klar', 'Partly cloudy': 'Teilweise bewölkt', Fog: 'Nebel', Snow: 'Schnee',
      Thunderstorms: 'Gewitter', 'Rain or drizzle': 'Regen oder Nieselregen', Overcast: 'Bedeckt', 'Daily forecast': 'Tagesvorhersage',
    },
  },
  es: {
    today: 'El tiempo hoy', high: 'Máxima', low: 'Mínima', rain: 'Probabilidad de lluvia', wind: 'Viento',
    hourly: 'Pronóstico por horas', now: 'Ahora',
    conditions: {
      'Clear sky': 'Despejado', 'Partly cloudy': 'Parcialmente nublado', Fog: 'Niebla', Snow: 'Nieve',
      Thunderstorms: 'Tormentas', 'Rain or drizzle': 'Lluvia o llovizna', Overcast: 'Cubierto', 'Daily forecast': 'Pronóstico diario',
    },
  },
  fr: {
    today: 'Météo du jour', high: 'Maximum', low: 'Minimum', rain: 'Risque de pluie', wind: 'Vent',
    hourly: 'Prévisions heure par heure', now: 'Maintenant',
    conditions: {
      'Clear sky': 'Ciel dégagé', 'Partly cloudy': 'Partiellement nuageux', Fog: 'Brouillard', Snow: 'Neige',
      Thunderstorms: 'Orages', 'Rain or drizzle': 'Pluie ou bruine', Overcast: 'Couvert', 'Daily forecast': 'Prévisions du jour',
    },
  },
};

export function weatherCopy(locale: string): WeatherCopy {
  return copy[locale.split('-')[0]!] ?? copy.en!;
}
