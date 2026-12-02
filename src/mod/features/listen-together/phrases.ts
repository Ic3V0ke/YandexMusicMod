const REGULAR_INVITES = [
  "{name} включил музыку. Пойдём слушать вместе?",
  "У {name} началась новая музыкальная сессия. Присоединишься?",
  "{name} зовёт разделить этот вайб. Ты с ним?",
  "Кажется, у {name} играет что-то интересное. Проверим?",
  "{name} уже слушает. Не хочешь оказаться рядом?",
  "У {name} заиграл новый трек. Включаемся вместе?",
  "{name} нажал на play. Повторим за ним?",
  "Музыка у {name} уже играет — тебя ждёт место рядом.",
  "{name} запустил свою волну. Настроимся на неё вместе?",
  "Один трек хорошо, а с {name} — лучше. Присоединяешься?",
];

const PROFANE_INVITES = [
  "{name}, этот мудак, опять включил свои говнотреки. Рискнёшь?",
  "Мудила {name} запустил музыку. Возможна кровь из ушей. Ты с ним?",
  "{name} решил испортить всем тишину. Поддержишь преступление?",
  "Этот говнарь {name} снова что-то включил. Пойдёшь проверять, насколько всё плохо?",
  "{name} запустил свою музыкальную шайтан-машину. Послушаешь с ним или бережёшь уши?",
  "Бля, {name} опять за своё. Включил треки и ждёт, пока ты подключишься.",
  "У {name} снова приступ охуенного музыкального вкуса. Разделишь симптомы?",
  "{name} включил очередной шедевр, блядь. Смелости хватит послушать вместе?",
  "Кто-то дал {name} доступ к плееру, и вот мы снова здесь. Присоединишься к катастрофе?",
  "{name} разводит музыкальный бардак. Поддержишь нахуй или сидишь тихо?",
];

let regularBag: number[] = [];
let profaneBag: number[] = [];

export function invitationText(name: string, profanity: boolean, random = Math.random): string {
  const source = profanity ? PROFANE_INVITES : REGULAR_INVITES;
  let bag = profanity ? profaneBag : regularBag;
  if (bag.length === 0) {
    bag = source.map((_, index) => index);
    for (let index = bag.length - 1; index > 0; index--) {
      const other = Math.floor(random() * (index + 1));
      [bag[index], bag[other]] = [bag[other]!, bag[index]!];
    }
    if (profanity) profaneBag = bag;
    else regularBag = bag;
  }
  const index = bag.pop()!;
  return source[index]!.replaceAll("{name}", name);
}

export function resetInvitationBags(): void {
  regularBag = [];
  profaneBag = [];
}
