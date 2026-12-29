import { isObject, isVec3 } from './model';
import { MAP_FORMAT, type MapDoc, type ValidationIssue, type ValidationResult } from './schema';

/**
 * Проверяет структуру карты. Возвращает список проблем с путями — его удобно
 * показывать в редакторе и использовать в тестах.
 */
export function validateMap(raw: unknown): ValidationResult {
  const issues: ValidationIssue[] = [];
  const add = (path: string, message: string) => issues.push({ path, message });

  if (!isObject(raw)) {
    add('', 'Документ карты должен быть объектом');
    return { ok: false, issues };
  }
  if (raw.format !== MAP_FORMAT) add('format', `Ожидается «${MAP_FORMAT}», получено «${String(raw.format)}»`);
  if (raw.version !== 1) add('version', `Ожидается версия 1, получено «${String(raw.version)}»`);
  if (!isObject(raw.metadata) || typeof raw.metadata.name !== 'string' || !raw.metadata.name.trim()) {
    add('metadata.name', 'У карты должно быть непустое название');
  }
  if (raw.compact !== undefined) {
    if (raw.compact !== 1) add('compact', `Неподдерживаемая версия компактной формы: ${String(raw.compact)}`);
    if (!Array.isArray(raw.columns)) add('columns', 'В компактной карте нет описания колонок');
  }
  if (!Array.isArray(raw.entities)) {
    add('entities', 'Список сущностей отсутствует');
    return { ok: false, issues };
  }
  if (raw.compact !== undefined) return { ok: issues.length === 0, issues };
  const ids = new Set<string>();
  raw.entities.forEach((e, i) => {
    const path = `entities[${i}]`;
    if (!isObject(e)) return add(path, 'Сущность должна быть объектом');
    if (typeof e.id !== 'string' || !e.id.trim()) add(`${path}.id`, 'Пустой id');
    else if (ids.has(e.id)) add(`${path}.id`, `Повторяющийся id «${e.id}»`);
    else ids.add(e.id);
    if (typeof e.name !== 'string' || !e.name.trim()) add(`${path}.name`, 'Пустое имя');
    if (typeof e.kind !== 'string' || !e.kind) add(`${path}.kind`, 'Не указан вид сущности');
    if (!isObject(e.transform)) add(`${path}.transform`, 'Нет трансформа');
    else {
      if (!isVec3(e.transform.position)) add(`${path}.transform.position`, 'Позиция должна быть вектором из конечных чисел');
      if (!isVec3(e.transform.rotation)) add(`${path}.transform.rotation`, 'Поворот должен быть вектором из конечных чисел');
      if (!isVec3(e.transform.scale)) add(`${path}.transform.scale`, 'Масштаб должен быть вектором из конечных чисел');
    }
    if (typeof e.visible !== 'boolean') add(`${path}.visible`, 'Флаг видимости должен быть логическим');
    if (typeof e.layer !== 'string' || !e.layer) add(`${path}.layer`, 'Не указан слой');
    if (!isObject(e.data)) add(`${path}.data`, 'Данные компонента должны быть объектом');
  });
  return { ok: issues.length === 0, issues };
}

/** Бросает ошибку с перечнем проблем, если карта невалидна. */
export function assertValidMap(raw: unknown): asserts raw is MapDoc {
  const result = validateMap(raw);
  if (!result.ok) {
    const first = result.issues.slice(0, 5).map((i) => `${i.path}: ${i.message}`).join('; ');
    throw new Error(`Карта не прошла проверку (${result.issues.length}): ${first}`);
  }
}
