// Отвод звука для волн частот. Должен встать раньше, чем плеер приложения соберёт Web Audio граф
import "./features/visualizer";
import "./features/audio-lab";
import "./features/transition-engine";

import { initFetchInterceptor } from "~/mod/features/utils";

// Инициализация мода utils для перехвата запросов к yandex api
initFetchInterceptor();

// Инициализация мода на разблокировку плюса
import "./features/plus-unlocker";

// Инициализация совместного прослушивания и сетевых подключений
import "./features/listen-together";

// Инициализация проверки и установки обновлений мода
import "./features/updates";

// Инициализация интерфейса мода
import "./features/ui/index";

// Инициализация мода на изменение шрифта
import "./features/font-changer";

// Инициализация мода на изменение размера интерфейса
import "./features/scale-changer";

// Инициализация мода на кастомные темы
import "./features/custom-themes";

// Инициализация мода на режим разработчика
import "./features/devtools";

// Инициализация мода авто-выбора качества
import "./features/auto-best-quality";

// Инициализация renderer части мода discordRPC
import "./features/discord-RPC/discordRPC";

// Инициализация settings
import "./features/settings";

// Инициализация мода для переопределения экспериментов
import "./features/experiments-toggle";

// Инициализация мода иммерсивного плеера (цвета альбома, большая обложка)
import "./features/immersive-player";

// Инициализация мода на анимации интерфейса приложения
import "./features/app-animations";

// Инициализация мода текстов песен (LRCLIB)
import "./features/lyrics";

// Инициализация сбора статистики прослушиваний
import "./features/stats";

// Закреп вайбов «Моей волны»
import "./features/vibe-pins";
