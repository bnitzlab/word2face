import './style.css';
import { getNeighbors, lookupWord } from './words.js';

const board = document.querySelector('.board');
const template = document.querySelector('#slot-template');
const picker = document.querySelector('.picker');
const heading = picker.querySelector('h2');
const form = picker.querySelector('form');
const input = form.querySelector('input');
const submit = form.querySelector('button');
const status = picker.querySelector('.status');
const back = picker.querySelector('.back');
const choices = picker.querySelector('.choices');
const enterChoice = choices.querySelector('.enter-choice');
const neighborChoice = choices.querySelector('.neighbor-choice');
const sources = picker.querySelector('.source-list');
const neighbors = picker.querySelector('.neighbor-list');

const slots = Array.from({ length: 4 }, (_, index) => {
  const element = template.content.firstElementChild.cloneNode(true);
  const slot = {
    element,
    add: element.querySelector('.add'),
    portrait: element.querySelector('.portrait'),
    label: element.querySelector('.word'),
    remove: element.querySelector('.remove'),
    canvas: element.querySelector('canvas'),
    renderer: null,
    word: '',
  };
  element.setAttribute('aria-label', 'Portrait slot ' + (index + 1));
  slot.add.setAttribute('aria-label', 'Add a word to slot ' + (index + 1));
  slot.add.addEventListener('click', () => openPicker(slot));
  slot.label.addEventListener('click', () => openPicker(slot));
  slot.remove.addEventListener('click', () => clearSlot(slot));
  board.append(element);
  return slot;
});

let activeSlot = null;
let selectionVersion = 0;
let placedWords = [];
let selectedSource = '';

function clearSlot(slot) {
  if (picker.open) closePicker();
  slot.renderer.dispose();
  slot.renderer = null;
  const freshCanvas = template.content.querySelector('canvas').cloneNode();
  slot.canvas.replaceWith(freshCanvas);
  slot.canvas = freshCanvas;
  slot.word = '';
  slot.label.textContent = '';
  slot.portrait.hidden = true;
  slot.add.hidden = false;
  slot.add.focus();
}

function resetEntry() {
  selectionVersion++;
  status.textContent = '';
  status.classList.remove('error');
  input.removeAttribute('aria-invalid');
}

function wordButton(word) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'word-option';
  button.dataset.word = word;
  button.textContent = word;
  return button;
}

function showPanel(panel, title, focus) {
  resetEntry();
  for (const item of [choices, form, sources, neighbors]) item.hidden = item !== panel;
  back.hidden = panel === choices || !placedWords.length;
  heading.textContent = title;
  heading.hidden = !title;
  picker.setAttribute('aria-label', title || 'Word options');
  if (!picker.open) picker.show();
  focus.focus();
}

function showChoices(focus = enterChoice) {
  showPanel(choices, '', focus);
}

function showEntry() {
  showPanel(form, 'Enter a word', input);
}

function chooseSource() {
  sources.replaceChildren(...placedWords.map(wordButton));
  const previous = Array.from(sources.children).find(button => button.dataset.word === selectedSource);
  showPanel(sources, neighborChoice.textContent, previous || sources.firstElementChild);
}

async function showNeighbors(source) {
  selectedSource = source;
  neighbors.replaceChildren();
  showPanel(neighbors, 'Neighbours of ' + source, back);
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
    if (version === selectionVersion) {
      status.classList.add('error');
      status.textContent = error.message;
    }
  }
}

function openPicker(slot) {
  if (picker.open) closePicker();
  activeSlot = slot;
  slot.element.append(picker);
  selectedSource = '';
  placedWords = [...new Set(slots.map(placed => placed.word).filter(Boolean))];
  input.value = '';
  submit.setAttribute('aria-label', slot.word ? 'Set word' : 'Add word');
  if (placedWords.length) showChoices();
  else showEntry();
}

function closePicker() {
  selectionVersion++;
  const slot = activeSlot;
  activeSlot = null;
  picker.close();
  (slot.word ? slot.label : slot.add).focus();
}

async function placeWord(text, sourceWord) {
  resetEntry();
  const version = selectionVersion;
  const slot = activeSlot;
  try {
    status.textContent = 'Loading word…';
    const [{ word, weights }, source] = await Promise.all([
      lookupWord(text), sourceWord ? lookupWord(sourceWord) : null,
    ]);
    if (version !== selectionVersion) return;
    if (!slot.renderer) {
      status.textContent = 'Loading face…';
      const [{ createPortrait }, { loadModel }] = await Promise.all([
        import('./portrait.js'), import('./gnm-deform.js'),
      ]);
      const model = await loadModel();
      if (version !== selectionVersion) return;
      try {
        slot.renderer = createPortrait(slot.canvas, model);
      } catch {
        throw new Error('Could not open the 3D view. Check WebGL in your browser.');
      }
    }
    slot.label.textContent = word;
    if (source) {
      const prefix = document.createElement('span');
      prefix.className = 'morph-source';
      prefix.textContent = source.word + ' → ';
      slot.label.prepend(prefix);
    }
    slot.renderer.update(weights, source?.weights, () => { slot.label.textContent = word; });
    slot.word = word;
    slot.canvas.setAttribute('aria-label', word + ' portrait');
    slot.label.setAttribute('aria-label', 'Change ' + word);
    slot.remove.setAttribute('aria-label', 'Remove ' + word);
    slot.add.hidden = true;
    slot.portrait.hidden = false;
    closePicker();
  } catch (error) {
    if (version !== selectionVersion) return;
    status.classList.add('error');
    status.textContent = error.message;
    if (!form.hidden) {
      input.setAttribute('aria-invalid', 'true');
      input.focus();
    }
  }
}

form.addEventListener('submit', event => {
  event.preventDefault();
  void placeWord(input.value);
});
input.addEventListener('input', resetEntry);
enterChoice.addEventListener('click', showEntry);
neighborChoice.addEventListener('click', chooseSource);
back.addEventListener('click', () => {
  if (!neighbors.hidden) chooseSource();
  else showChoices(form.hidden ? neighborChoice : enterChoice);
});
picker.querySelector('.close').addEventListener('click', closePicker);
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !picker.open) return;
  event.preventDefault();
  closePicker();
});
sources.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (button) void showNeighbors(button.dataset.word);
});
neighbors.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (button) void placeWord(button.dataset.word, selectedSource);
});

picker.addEventListener('keydown', event => {
  if (!event.target.matches('.menu-option, .word-option')) return;
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  event.preventDefault();
  const next = event.key === 'ArrowDown' ? event.target.nextElementSibling : event.target.previousElementSibling;
  next?.focus();
});
