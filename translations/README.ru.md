<div align="center">

# 🔍 CodePulse CLI

<img src="../logo.svg" alt="CodePulse Logo" width="120" height="120" style="filter: brightness(0) invert(1);" />

### 🚀 Продвинутый Движок Архитектурного Анализа и Здоровья Кода

**Архитектурный Интеллект • Семантическое Моделирование • Мониторинг в Реальном Времени • Готовность к ИИ-агентам**

CodePulse — это движок архитектурного здоровья следующего поколения, разработанный для масштабных проектов на JavaScript, TypeScript, Python и смешанных языках. Он предоставляет глубокое системное понимание структуры кода, рисков зависимостей и эволюционных трендов, позволяя командам и ИИ-агентам поддерживать надежные и сопровождаемые кодовые базы с хирургической точностью.

**Эволюция v5.2:** Представляем нашу новую нелинейную модель оценки, метрику уверенности 🛡️️ Confidence Metric и **Архитектурный Режим Призрака (Ghost Mode)**.

![CodePulse Health](../badge.svg)
[![NPM Version](https://img.shields.io/npm/v/@archpulse/codepulse?style=for-the-badge&color=0ea5e9)](https://www.npmjs.com/package/@archpulse/codepulse)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=for-the-badge)](https://opensource.org/licenses/MIT)
[![Node Version](https://img.shields.io/badge/Node-16%2B-brightgreen?style=for-the-badge)](https://nodejs.org/)

---

### 🌐 Многоязычная Поддержка
[English](../README.md) | [Українська](./README.ua.md) | [Русский](./README.ru.md) | [Čeština](./README.cs.md) | [한국어](./README.ko.md) | [Deutsch](./README.de.md) | [Français](./README.fr.md)

### 📖 Полная Документация
[English](../docs/CODEPULSE_FULL_DOCS.md) | [Українська](./CODEPULSE_FULL_DOCS.ua.md) | [Русский](./CODEPULSE_FULL_DOCS.ru.md) | [Čeština](./CODEPULSE_FULL_DOCS.cs.md) | [한국어](./CODEPULSE_FULL_DOCS.ko.md) | [Deutsch](./CODEPULSE_FULL_DOCS.de.md) | [Français](./CODEPULSE_FULL_DOCS.fr.md)

</div>

---

## ⚡ Быстрый Старт

### Установка

```bash
npm install -g @archpulse/codepulse
```

### Первый Сканирование

```bash
# Проанализируйте свой проект и создайте HTML-отчет
codepulse scan .

# Запустите интерактивную TUI-панель в реальном времени
codepulse watch .
```

---

## 🚀 Производительность и Движки Анализа

CodePulse предлагает два различных пути анализа, оптимизированных для разных рабочих процессов. Мы строим всестороннюю системную модель всего вашего проекта, выходя далеко за рамки стандартного линтинга файлов.

### Быстрый Режим (Ultra-fast scanning)
*Фокус: Мгновенная обратная связь по основному архитектурному здоровью.*

| Инструмент | Движок | Время выполнения (с) |
|------------|--------|----------------------|
| **ESLint** | Базовый | ~4.8s |
| **CodePulse** | **Oxlint Engine** | **~2.8s** |

### Режим Расширенного Анализа (Полная совместимость с экосистемой)
*Фокус: Глубокие архитектурные инсайты, сложный анализ зависимостей и полная совместимость с правилами ESLint.*

| Инструмент | Движок | Время выполнения (с) |
|------------|--------|----------------------|
| **ESLint** | Raw Baseline | ~3.3s |
| **CodePulse** | **ESLint + Systemic Analysis** | **~5.5s** |

> **Почему такая разница?**
> В **Режиме Расширенного Анализа** CodePulse выполняет полный набор правил ESLint вашего проекта **плюс** собственный системный анализ (граф зависимостей, выявление цикличности, проверка архитектурных границ и историческая текучесть). Результатом является унифицированный отчет, сочетающий стандартный линтинг с глубоким структурным интеллектом.

---

## 🔍 Режимы Сканирования и Движки

### Выбор Движка

```bash
# Автоопределение (По умолчанию)
# Использует ESLint, если найдена конфигурация, иначе Oxlint
codepulse scan .

# Принудительный ультрабыстрый режим (на базе Oxlint)
codepulse scan . --engine oxlint

# Принудительный режим расширенного анализа (выше точность и совместимость)
codepulse scan . --engine eslint
# или
codepulse scan . --precision
```

### Подробные / Отладочные Режимы

```bash
# Только системные проблемы программы
codepulse scan . -d

# Отладка линтера (показывает сырой вывод инструментов)
codepulse scan . -ld
```

---

## 🏆 Основные Преимущества и Конкурентность

CodePulse — это единственный инструмент, который плавно объединяет статический анализ AST, аналитику текучести и связности на основе Git, а также нативную интеграцию MCP для рабочих процессов ИИ-агентов. Оптимизированный для современных сред разработки, он дает ответ на вопрос: "как было, как есть и что делать дальше".

| Функция | Описание |
|---------|------|
| **🏛️️ Архитектурный Радар** | Определяйте слои и автоматически выявляйте нарушения границ |
| **💡 Семантическое Дублирование** | Структурное хеширование на основе AST находит идентичную логику, а не только строки |
| **🔄 Разрушитель Циклических Зависимостей** | Выявляйте и визуализируйте циклические импорты и петли зависимостей |
| **⚡ Режим Watch в Реальном Времени** | Интерактивная TUI-панель, обновляемая при написании кода |
| **🚀 Параллельный Конвейер** | Основной анализ, быстрые линтеры и проверки безопасности работают одновременно |
| **📦 Умное Кэширование** | Эффективно переиспользует результаты для неизмененных файлов |
| **🛠️️ Авто-настройка Линтеров** | Автоматически устанавливает необходимые внешние линтеры для вашего проекта |
| **🎨 Профессиональный TUI/CLI** | Насыщенные цвета, интерактивная визуализация и четкая обратная связь |
| **🌐 Поддержка 7 Языков** | Полная локализация для международных команд разработки |
| **📄 Управление Лицензиями** | Мгновенно генерируйте и проверяйте лицензии Open Source |

---

## 📋 Справочник Команд

### Основные Команды

| Команда | Описание |
|---------|------|
| `codepulse scan [dir]` | Полный анализ + HTML-отчет + бейдж статуса |
| `codepulse watch [dir]` | Интерактивная TUI-панель в реальном времени |
| `codepulse verify [dir]` | **[GOD TIER]** Глубокая верификация: сборка, типизация и тесты |
| `codepulse audit [dir]` | **[NEW]** Всесторонний архитектурный аудит и генерация `AUDIT.md` |
| `codepulse ghost <file>` | **[NEW]** Прогноз "радиуса поражения" архитектуры при изменении файла |
| `codepulse mcp` | Запуск сервера Model Context Protocol (MCP) для ИИ-агентов |
| `codepulse setup-mcp` | Генерация конфигурации MCP и файлов правил для агентов |
| `codepulse stats [dir]` | Быстрая статистика проекта и обзор здоровья |
| `codepulse explain [topic]` | Детальное объяснение и советы по исправлению конкретных проблем |

### Продвинутая Аналитика

| Команда | Описание |
|---------|------|
| `codepulse pr-risk [dir]` | Оценка архитектурного риска изменений в Pull Request |
| `codepulse coupling [dir]` | Выявление "временной связности" (файлы, меняющиеся вместе) |
| `codepulse health-trend` | Визуализация эволюции оценки здоровья со временем |
| `codepulse heatmap [dir]` | Интерактивная теплокарта зон риска кодовой базы |
| `codepulse diff <branch>` | Сравнение архитектурного здоровья между ветками |
| `codepulse time-machine` | Анализ истории и эволюции графа зависимостей |
| `codepulse profile` | Корреляция данных профайлера со сложностью кода |
| `codepulse synth [dir]` | Генерация плана синтетического стресс-теста для вашей архитектуры |

---

## 🏛️️ Архитектурное Управление

Контролируйте структуру и границы вашего проекта с помощью `.codepulse.json`:

```json
{
  "architecture": {
    "layers": [
      { 
        "name": "UI", 
        "pattern": "src/ui/.*", 
        "allowDependenciesFrom": ["Services", "Utils"] 
      },
      { 
        "name": "Services", 
        "pattern": "src/services/.*", 
        "allowDependenciesFrom": ["DB", "Utils"] 
      },
      { 
        "name": "DB", 
        "pattern": "src/db/.*", 
        "allowDependenciesFrom": ["Utils"] 
      }
    ],
    "strict": true
  }
}
```

---

## 🔌 Система Плагинов

Расширяйте CodePulse собственными правилами анализа, адаптированными под нужды вашей команды.

### Создание Плагина

Создайте TypeScript/JavaScript плагин в директории `plugins/` вашего проекта:

```typescript
import { Rule, AnalysisContext, Issue } from '@archpulse/codepulse';

export default class CustomQualityRule implements Rule {
  name = 'custom-quality-rule';
  description = 'Гарантирует соблюдение стандартов команды';
  version = '1.0.0';
  category = 'code-quality';

  run(context: AnalysisContext): Issue[] {
    // Собственная логика анализа
    return [];
  }
}
```

📘 **[Узнать больше о разработке плагинов →](../docs/PLUGINS.md)**

---

## 🤖 Интеграция с ИИ-агентами (MCP)

CodePulse содержит нативный сервер **Model Context Protocol (MCP)**, позволяющий ИИ-ассистентам (Claude, Cursor и др.) выполнять архитектурный анализ экспертного уровня.

### Настройка для ИИ-ассистентов

```bash
# Настройте MCP и сгенерируйте правила для IDE
codepulse setup-mcp
```

Эта команда генерирует оптимизированные правила для различных IDE и агентов (`.cursorrules`, `.clinerules`, `CLAUDE.md` и др.), инструктируя их использовать инструменты CodePulse для более глубокого понимания контекста.

### Инструменты для Агентов (17+ инструментов)

| Инструмент | Описание |
|------------|------|
| `codepulse_identity` | Получение оценки здоровья и выявление критических "God Files" |
| `get_file_context` | Глубокое архитектурное досье (связность, риск, сложность) файла |
| `predict_change_impact` | Прогноз транзитивного радиуса поражения при изменении символа |
| `optimize_context` | **[NEW]** Фильтрация и идентификация минимально необходимых файлов |
| `find_similar_functions` | Поиск структурных дубликатов на основе AST по всему проекту |
| `suggest_split_strategy` | Конкретный план декомпозиции и рефакторинга больших файлов |
| `simulate_edit` | Валидация предложенных изменений на соответствие архитектурным правилам |

---

## 🛠️️ Интеграция CI/CD

Автоматизируйте архитектурные обзоры в ваших рабочих процессах GitHub.

```yaml
- name: CodePulse Review
  uses: archpulse/codepulse@v5
  with:
    command: 'review'
    github_token: ${{ secrets.GITHUB_TOKEN }}
```

**Возможности CI:**
- **Review:** Публикация резюме PR и анализа влияния непосредственно в GitHub.
- **Verify:** Контроль прохождения сборки, типизации и тестов.
- **Audit:** Генерация артефактов `AUDIT.md` для каждой сборки.

---

## 🚀 Визуализации

<table>
  <tr>
    <td align="center">
      <img src="../screenshots/report.png" alt="HTML Report" width="250"/>
      <br><strong>Интерактивный HTML-отчет</strong>
    </td>
    <td align="center">
      <img src="../screenshots/coupling.png" alt="Temporal Coupling" width="250"/>
      <br><strong>Аналитика временной связности</strong>
    </td>
    <td align="center">
      <img src="../screenshots/ghost.png" alt="Ghost Mode" width="250"/>
      <br><strong>Архитектурный Режим Призрака</strong>
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="../screenshots/health_trend.png" alt="Health Trend" width="250"/>
      <br><strong>Эволюция здоровья проекта</strong>
    </td>
    <td align="center">
      <img src="../screenshots/heatmap.png" alt="Risk Heatmap" width="250"/>
      <br><strong>Интерактивная теплокарта рисков</strong>
    </td>
    <td align="center">
      <img src="../screenshots/watch_improved.png" alt="Real-time TUI" width="250"/>
      <br><strong>Продвинутая TUI-панель</strong>
    </td>
  </tr>
</table>

---

## 🌐 Локализация

Полная поддержка нескольких языков:

```bash
# Помощь на французском
codepulse --help --lang fr

# Сканирование на русском
codepulse scan . --lang ru

# Watch на немецком
codepulse watch . --lang de
```

**Поддерживаются:** English, Українська, Русский, Čeština, 한국어, Deutsch, Français

---

## 💻 Системные Требования

- **Node.js**: 16.0.0+
- **ОС**: Linux, macOS, Windows
- **RAM**: 512MB (1GB+ рекомендовано для крупных проектов)

---

## 🤝 Вклад в Проект

Мы рады вашему вкладу! Пожалуйста, ознакомьтесь с нашим [Руководством для контрибьюторов](../CONTRIBUTING.md).

```bash
git clone https://github.com/archpulse/codepulse-cli.git
npm install
npm test
npm run dev -- scan .
```

---

## 📄 Лицензия

MIT License © 2024 ArchPulse

---

<div align="center">

### ⭐ Нравится CodePulse? Поставьте нам звездочку на GitHub!

**archpulse**

</div>
