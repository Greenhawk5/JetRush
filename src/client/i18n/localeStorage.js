import { Storage } from '../engine/Storage.js';

export const SupportedLanguages = {
    EN: 'en',
    FA: 'fa'
};

export function getStoredLanguage() {
    return Storage.getLanguage();
}

export function setStoredLanguage(lang) {
    return Storage.setLanguage(lang);
}

