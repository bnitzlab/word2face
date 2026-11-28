import { loadModel } from './gnm-deform.js';
import { calculateAlgebra, getNeighbors, lookupWord } from './words.js';

const board = document.querySelector('.board');
const template = document.querySelector('#slot-template');
const picker = document.querySelector('.picker');
const form = picker.querySelector('.entry');
const input = form.querySelector('input');
const transformForm = picker.querySelector('.transform-entry');
const fromInput = transformForm.elements.namedItem('from');
const toInput = transformForm.elements.namedItem('to');
const algebraForm = picker.querySelector('.algebra-entry');
const algebraInputs = ['a', 'b', 'c'].map(name => algebraForm.elements.namedItem(name));
const algebraOperators = ['first-operator', 'second-operator'].map(name => algebraForm.elements.namedItem(name));
const operatorMenus = Array.from(algebraForm.querySelectorAll('.operator-menu'));
const status = picker.querySelector('.status');
const back = picker.querySelector('.back');
const choices = picker.querySelector('.choices');
const enterChoice = choices.querySelector('.enter-choice');
const neighborChoice = choices.querySelector('.neighbor-choice');
const transformChoice = choices.querySelector('.transform-choice');
const algebraChoice = choices.querySelector('.algebra-choice');
const sources = picker.querySelector('.source-list');
const neighbors = picker.querySelector('.neighbor-list');

const slots = Array.from({ length: 4 }, (_, index) => {
  const element = template.content.firstElementChild.cloneNode(true);
  const slot = {
    element,
    add: element.querySelector('.add'),
    portrait: element.querySelector('.portrait'),
    label: element.querySelector('.word'),
    replay: element.querySelector('.replay'),
    remove: element.querySelector('.remove'),
    canvas: element.querySelector('canvas'),
    renderer: null,
    source: null,
    target: null,
  };
  element.setAttribute('aria-label', 'Portrait slot ' + (index + 1));
  slot.add.setAttribute('aria-label', 'Add a word to slot ' + (index + 1));
  slot.add.addEventListener('click', () => openPicker(slot));
  slot.replay.addEventListener('click', () => playPortrait(slot));
  slot.remove.addEventListener('click', () => clearSlot(slot));
  board.append(element);
  return slot;
});

let activeSlot = null;
let selectionVersion = 0;
let neighborSource = '';
let neighborSources = new Map();

function closeOperatorMenus() {
  for (const menu of operatorMenus) {
    menu.hidden = true;
    menu.previousElementSibling.setAttribute('aria-expanded', 'false');
  }
}

function openOperatorMenu(toggle) {
  closeOperatorMenus();
  const menu = toggle.nextElementSibling;
  menu.hidden = false;
  toggle.setAttribute('aria-expanded', 'true');
  menu.querySelector('[aria-checked="true"]').focus();
}

function setOperator(toggle, value) {
  toggle.value = value;
  toggle.textContent = value === '+' ? '+' : '−';
  const position = toggle.name === 'first-operator' ? 'First' : 'Second';
  toggle.setAttribute('aria-label', position + ' operator: ' + (value === '+' ? 'add' : 'subtract'));
  for (const option of toggle.nextElementSibling.children) {
    option.setAttribute('aria-checked', String(option.value === value));
  }
}

function playPortrait(slot) {
  slot.renderer.update(slot.target, slot.source);
}

function clearSlot(slot) {
  if (picker.open) closePicker();
  slot.renderer.dispose();
  slot.renderer = null;
  const freshCanvas = template.content.querySelector('canvas').cloneNode();
  slot.canvas.replaceWith(freshCanvas);
  slot.canvas = freshCanvas;
  slot.source = null;
  slot.target = null;
  slot.label.textContent = '';
  slot.portrait.hidden = true;
  slot.add.hidden = false;
  slot.add.focus();
}

function resetEntry() {
  selectionVersion++;
  status.textContent = '';
  status.classList.remove('error');
  for (const field of [input, fromInput, toInput, ...algebraInputs]) field.removeAttribute('aria-invalid');
}

function showError(error) {
  status.classList.add('error');
  status.textContent = error.message;
}

function wordButton(word) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'word-option';
  button.textContent = word;
  return button;
}

function showPanel(panel, label, focus) {
  closeOperatorMenus();
  resetEntry();
  for (const item of [choices, form, sources, neighbors, transformForm, algebraForm]) item.hidden = item !== panel;
  back.hidden = panel === choices;
  picker.setAttribute('aria-label', label);
  if (!picker.open) picker.show();
  focus.focus();
}

function showChoices(focus = enterChoice) {
  showPanel(choices, 'Word options', focus);
}

function chooseSource() {
  neighborSources = new Map(slots.filter(slot => slot.target).map(slot => [slot.target.word, slot.target]));
  sources.replaceChildren(...Array.from(neighborSources.keys(), wordButton));
  const previous = Array.from(sources.children).find(button => button.textContent === neighborSource);
  showPanel(sources, neighborChoice.textContent, previous || sources.firstElementChild);
}

async function showNeighbors(source) {
  neighborSource = source.word;
  neighbors.replaceChildren();
  showPanel(neighbors, 'Neighbours of ' + source.word, back);
  const version = selectionVersion;
  status.textContent = 'Loading neighbours…';
  try {
    const words = await getNeighbors(source);
    if (version !== selectionVersion) return;
    neighbors.replaceChildren(...words.map(wordButton));
    neighbors.scrollTop = 0;
    status.textContent = '';
    if (document.activeElement === back) neighbors.firstElementChild?.focus();
  } catch (error) {
    if (version === selectionVersion) showError(error);
  }
}

function openPicker(slot) {
  if (picker.open) closePicker();
  activeSlot = slot;
  slot.element.append(picker);
  neighborSource = '';
  neighborChoice.disabled = !slots.some(placed => placed.target);
  form.reset();
  transformForm.reset();
  algebraForm.reset();
  algebraOperators.forEach((toggle, index) => setOperator(toggle, index === 0 ? '-' : '+'));
  showChoices();
}

function closePicker(focusTarget = activeSlot.add) {
  closeOperatorMenus();
  selectionVersion++;
  activeSlot = null;
  picker.close();
  focusTarget.focus();
}

async function placeWord(targetText, sourceText) {
  resetEntry();
  const version = selectionVersion;
  const slot = activeSlot;
  const manualPair = !transformForm.hidden;
  const algebra = !algebraForm.hidden;
  let field = manualPair ? fromInput : null;
  try {
    status.textContent = 'Loading word…';
    const source = sourceText === undefined ? null : await lookupWord(sourceText);
    field = manualPair ? toInput : form.hidden ? null : input;
    const target = algebra
      ? await calculateAlgebra(algebraInputs.map(field => field.value), algebraOperators.map(field => field.value))
      : await lookupWord(targetText);
    if (version !== selectionVersion) return;
    field = null;
    if (!slot.renderer) {
      status.textContent = 'Loading face…';
      const [{ createPortrait }, model] = await Promise.all([import('./portrait.js'), loadModel()]);
      if (version !== selectionVersion) return;
      try {
        slot.renderer = createPortrait(slot.canvas, model);
      } catch {
        throw new Error('Could not open the 3D view. Check WebGL in your browser.');
      }
    }
    if (source) {
      const from = document.createElement('span');
      const to = document.createElement('span');
      from.textContent = source.word;
      to.textContent = target.word;
      slot.label.replaceChildren(from, ' → ', to);
    } else {
      slot.label.textContent = target.word;
    }
    slot.label.classList.toggle('algebra-label', algebra);
    slot.source = source;
    slot.target = target;
    playPortrait(slot);
    slot.replay.hidden = !source;
    slot.canvas.setAttribute('aria-label', target.word + ' portrait');
    slot.remove.setAttribute('aria-label', 'Remove ' + target.word);
    slot.add.hidden = true;
    slot.portrait.hidden = false;
    closePicker(slot.canvas);
  } catch (error) {
    if (version !== selectionVersion) return;
    showError(error);
    if (algebra && error.termIndex !== undefined) field = algebraInputs[error.termIndex];
    if (field) {
      field.setAttribute('aria-invalid', 'true');
      field.focus();
    }
  }
}

picker.addEventListener('submit', event => {
  event.preventDefault();
  const fields = event.target.querySelectorAll('input[required]');
  const missing = Array.from(fields).find(field => !field.value.trim());
  if (missing) {
    resetEntry();
    missing.focus();
    return;
  }
  if (event.target === transformForm) void placeWord(toInput.value, fromInput.value);
  else if (event.target === algebraForm) void placeWord();
  else void placeWord(input.value);
});
picker.addEventListener('input', resetEntry);
picker.addEventListener('change', resetEntry);
enterChoice.addEventListener('click', () => showPanel(form, 'Enter a word', input));
neighborChoice.addEventListener('click', chooseSource);
transformChoice.addEventListener('click', () => showPanel(transformForm, 'From x to y', fromInput));
algebraChoice.addEventListener('click', () => showPanel(algebraForm, 'Word algebra', algebraInputs[0]));
back.addEventListener('click', () => {
  if (!neighbors.hidden) chooseSource();
  else if (!sources.hidden) showChoices(neighborChoice);
  else if (!transformForm.hidden) showChoices(transformChoice);
  else if (!algebraForm.hidden) showChoices(algebraChoice);
  else showChoices();
});
picker.querySelector('.close').addEventListener('click', () => closePicker());
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !picker.open) return;
  event.preventDefault();
  closePicker();
});
sources.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (button) void showNeighbors(neighborSources.get(button.textContent));
});
neighbors.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (button) void placeWord(button.textContent);
});

algebraForm.addEventListener('click', event => {
  const toggle = event.target.closest('.operator-toggle');
  if (toggle) {
    if (toggle.getAttribute('aria-expanded') === 'true') closeOperatorMenus();
    else openOperatorMenu(toggle);
  }
  const option = event.target.closest('.operator-option');
  if (option) {
    const control = option.parentElement.previousElementSibling;
    setOperator(control, option.value);
    resetEntry();
    closeOperatorMenus();
    control.focus();
  }
});

algebraForm.addEventListener('keydown', event => {
  const toggle = event.target.closest('.operator-toggle');
  if (toggle && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
    event.preventDefault();
    openOperatorMenu(toggle);
  }
  const menu = event.target.closest('.operator-menu');
  if (!menu) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    closeOperatorMenus();
    menu.previousElementSibling.focus();
  } else if (event.key === 'Tab') {
    closeOperatorMenus();
    menu.previousElementSibling.focus();
  } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
    event.preventDefault();
    const options = Array.from(menu.children);
    const index = options.indexOf(document.activeElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1
      : (index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
    options[next].focus();
  }
});

document.addEventListener('pointerdown', event => {
  if (!event.target.closest('.operator')) closeOperatorMenus();
});
algebraForm.addEventListener('focusout', event => {
  if (!event.relatedTarget?.closest('.operator')) closeOperatorMenus();
});

picker.addEventListener('keydown', event => {
  if (!event.target.matches('.menu-option, .word-option')) return;
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  event.preventDefault();
  const buttons = Array.from(event.target.parentElement.querySelectorAll('button:enabled'));
  const step = event.key === 'ArrowDown' ? 1 : -1;
  buttons[buttons.indexOf(event.target) + step]?.focus();
});
