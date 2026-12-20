import type { BriefLanguage } from '../core/brief-language';

type TrainingCopy = {
  label: string;
  action: string;
};

type GarminCopy = {
  update: string;
  updating: string;
  sleep: string;
  latest: string;
  noWorkout: string;
  training: string;
  noSuggestion: string;
  updated: string;
  unavailable: string;
  updateError: string;
  history: string;
  nights: string;
  workouts: string;
  averageSleep: string;
  trainingTime: string;
  sleepHistory: string;
  hour: string;
  minute: string;
  nightUnit: string;
  dayUnit: string;
  over: string;
  pending: (days: number) => string;
  recovery: TrainingCopy;
  easy: TrainingCopy;
  routine: TrainingCopy;
};

export const garminCopy: Record<BriefLanguage, GarminCopy> = {
  en: {
    update: 'Update Garmin', updating: 'Updating…', sleep: 'Sleep', latest: 'Latest workout',
    noWorkout: 'No workout available.', training: 'Today’s training',
    noSuggestion: 'Sync today’s sleep or Body Battery to see a suggestion.', updated: 'Updated',
    unavailable: 'Unavailable', updateError: 'Garmin could not update. Try again.',
    history: 'Garmin history', nights: 'Nights with sleep data', workouts: 'Recorded workouts',
    averageSleep: 'Average sleep', trainingTime: 'Training', sleepHistory: 'Sleep history',
    hour: 'h', minute: 'min', nightUnit: 'nights', dayUnit: 'days', over: 'over',
    pending: (days) => `Update Garmin to apply the selected history length (${days}).`,
    recovery: { label: 'Recovery', action: 'Consider a relaxed walk, gentle mobility or a rest day.' },
    easy: { label: 'Easy movement', action: 'Choose a comfortable walk or an easy spin if you feel up for it.' },
    routine: { label: 'Regular routine', action: 'If you feel rested, stick with a familiar session at a comfortable effort.' },
  },
  ru: {
    update: 'Обновить Garmin', updating: 'Обновляем…', sleep: 'Сон', latest: 'Последняя тренировка',
    noWorkout: 'Тренировок нет.', training: 'Тренировка на сегодня',
    noSuggestion: 'Обновите данные сна или Body Battery за сегодня, чтобы увидеть рекомендацию.', updated: 'Обновлено',
    unavailable: 'Нет данных', updateError: 'Не удалось обновить Garmin. Попробуйте ещё раз.',
    history: 'Период данных Garmin', nights: 'Ночи с данными о сне', workouts: 'Записано тренировок',
    averageSleep: 'Средний сон', trainingTime: 'Тренировки', sleepHistory: 'История сна',
    hour: 'ч', minute: 'мин', nightUnit: 'ноч.', dayUnit: 'дн.', over: 'за',
    pending: (days) => `Обновите Garmin, чтобы применить выбранный период (${days} дн.).`,
    recovery: { label: 'Восстановление', action: 'Подойдёт спокойная прогулка, лёгкая разминка или день отдыха.' },
    easy: { label: 'Лёгкая активность', action: 'Если есть силы, прогуляйтесь или покатайтесь на велосипеде в спокойном темпе.' },
    routine: { label: 'Привычный режим', action: 'Если чувствуете себя отдохнувшим, проведите привычную тренировку с комфортной нагрузкой.' },
  },
  pl: {
    update: 'Odśwież Garmin', updating: 'Odświeżanie…', sleep: 'Sen', latest: 'Ostatni trening',
    noWorkout: 'Brak treningów.', training: 'Dzisiejszy trening',
    noSuggestion: 'Zsynchronizuj dzisiejszy sen lub Body Battery, aby zobaczyć sugestię.', updated: 'Zaktualizowano',
    unavailable: 'Brak danych', updateError: 'Nie udało się odświeżyć Garmin. Spróbuj ponownie.',
    history: 'Zakres danych Garmin', nights: 'Noce z danymi o śnie', workouts: 'Zapisane treningi',
    averageSleep: 'Średni sen', trainingTime: 'Trening', sleepHistory: 'Historia snu',
    hour: 'godz.', minute: 'min', nightUnit: 'nocy', dayUnit: 'dni', over: 'z',
    pending: (days) => `Odśwież Garmin, aby zastosować wybrany okres (${days} dni).`,
    recovery: { label: 'Odpoczynek', action: 'Rozważ spokojny spacer, lekką rozgrzewkę lub dzień odpoczynku.' },
    easy: { label: 'Lekka aktywność', action: 'Jeśli masz siłę, wybierz spacer lub spokojną jazdę na rowerze.' },
    routine: { label: 'Zwykły trening', action: 'Jeśli czujesz się wypoczęty, wybierz znany trening o wygodnej intensywności.' },
  },
  uk: {
    update: 'Оновити Garmin', updating: 'Оновлення…', sleep: 'Сон', latest: 'Останнє тренування',
    noWorkout: 'Тренувань немає.', training: 'Тренування на сьогодні',
    noSuggestion: 'Оновіть сьогоднішні дані сну або Body Battery, щоб побачити рекомендацію.', updated: 'Оновлено',
    unavailable: 'Немає даних', updateError: 'Не вдалося оновити Garmin. Спробуйте ще раз.',
    history: 'Період даних Garmin', nights: 'Ночі з даними про сон', workouts: 'Записано тренувань',
    averageSleep: 'Середній сон', trainingTime: 'Тренування', sleepHistory: 'Історія сну',
    hour: 'год', minute: 'хв', nightUnit: 'ноч.', dayUnit: 'дн.', over: 'за',
    pending: (days) => `Оновіть Garmin, щоб застосувати вибраний період (${days} дн.).`,
    recovery: { label: 'Відновлення', action: 'Обирайте спокійну прогулянку, легку розминку або день відпочинку.' },
    easy: { label: 'Легка активність', action: 'Якщо маєте сили, прогуляйтеся або покатайтеся на велосипеді в спокійному темпі.' },
    routine: { label: 'Звичний режим', action: 'Якщо ви відпочили, проведіть звичне тренування з комфортним навантаженням.' },
  },
  de: {
    update: 'Garmin aktualisieren', updating: 'Wird aktualisiert…', sleep: 'Schlaf', latest: 'Letztes Training',
    noWorkout: 'Kein Training vorhanden.', training: 'Heutiges Training',
    noSuggestion: 'Synchronisiere den heutigen Schlaf oder Body Battery für einen Vorschlag.', updated: 'Aktualisiert',
    unavailable: 'Keine Daten', updateError: 'Garmin konnte nicht aktualisiert werden. Versuche es erneut.',
    history: 'Garmin-Zeitraum', nights: 'Nächte mit Schlafdaten', workouts: 'Aufgezeichnete Trainings',
    averageSleep: 'Durchschnittlicher Schlaf', trainingTime: 'Training', sleepHistory: 'Schlafverlauf',
    hour: 'Std.', minute: 'Min.', nightUnit: 'Nächte', dayUnit: 'Tage', over: 'über',
    pending: (days) => `Aktualisiere Garmin, um den gewählten Zeitraum anzuwenden (${days} Tage).`,
    recovery: { label: 'Erholung', action: 'Wie wäre es mit einem Spaziergang, sanfter Bewegung oder einem Ruhetag?' },
    easy: { label: 'Leichte Bewegung', action: 'Wenn dir danach ist, geh spazieren oder fahr gemütlich Rad.' },
    routine: { label: 'Gewohntes Training', action: 'Wenn du dich ausgeruht fühlst, trainiere wie gewohnt bei angenehmer Belastung.' },
  },
  es: {
    update: 'Actualizar Garmin', updating: 'Actualizando…', sleep: 'Sueño', latest: 'Último entrenamiento',
    noWorkout: 'No hay entrenamientos.', training: 'Entrenamiento de hoy',
    noSuggestion: 'Sincroniza el sueño de hoy o Body Battery para ver una sugerencia.', updated: 'Actualizado',
    unavailable: 'Sin datos', updateError: 'No se pudo actualizar Garmin. Inténtalo de nuevo.',
    history: 'Periodo de Garmin', nights: 'Noches con datos de sueño', workouts: 'Entrenamientos registrados',
    averageSleep: 'Sueño medio', trainingTime: 'Entrenamiento', sleepHistory: 'Historial de sueño',
    hour: 'h', minute: 'min', nightUnit: 'noches', dayUnit: 'días', over: 'en',
    pending: (days) => `Actualiza Garmin para aplicar el periodo elegido (${days} días).`,
    recovery: { label: 'Recuperación', action: 'Considera un paseo tranquilo, movilidad suave o un día de descanso.' },
    easy: { label: 'Actividad ligera', action: 'Si te apetece, da un paseo o sal en bici a un ritmo suave.' },
    routine: { label: 'Rutina habitual', action: 'Si te sientes descansado, haz tu entrenamiento habitual a un ritmo cómodo.' },
  },
  fr: {
    update: 'Actualiser Garmin', updating: 'Actualisation…', sleep: 'Sommeil', latest: 'Dernier entraînement',
    noWorkout: 'Aucun entraînement disponible.', training: 'Entraînement du jour',
    noSuggestion: 'Synchronisez votre sommeil du jour ou Body Battery pour voir une suggestion.', updated: 'Actualisé',
    unavailable: 'Données indisponibles', updateError: 'Impossible d’actualiser Garmin. Réessayez.',
    history: 'Période Garmin', nights: 'Nuits avec des données de sommeil', workouts: 'Entraînements enregistrés',
    averageSleep: 'Sommeil moyen', trainingTime: 'Entraînement', sleepHistory: 'Historique du sommeil',
    hour: 'h', minute: 'min', nightUnit: 'nuits', dayUnit: 'jours', over: 'sur',
    pending: (days) => `Actualisez Garmin pour appliquer la période choisie (${days} jours).`,
    recovery: { label: 'Récupération', action: 'Envisagez une promenade, quelques mouvements doux ou une journée de repos.' },
    easy: { label: 'Activité légère', action: 'Si vous en avez envie, marchez ou roulez à vélo à une allure tranquille.' },
    routine: { label: 'Routine habituelle', action: 'Si vous vous sentez reposé, faites votre séance habituelle à une intensité confortable.' },
  },
};
