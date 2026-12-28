import _ from "lodash";
export function getObjectByString(path, obj, separator = '.') {
    const properties = Array.isArray(path) ? path : path.split(separator);
    return properties.reduce((prev, curr) => prev?.[curr], obj);
}
export function getAllowedCommonStates(path, obj, separator = '.') {
    const objByString = getObjectByString(path, obj, separator);
    const states = {};
    if (objByString) {
        for (const str of objByString) {
            states[str] = str;
        }
        return states;
    }
    return undefined;
}
export function zeroPad(source, places) {
    const zero = places - source.toString().length + 1;
    return Array(+(zero > 0 && zero)).join('0') + source;
}
/**
 * Collect all properties used in tree defintions
 *
 * @param treefDefintion see `tree-devices.ts` and `tree-clients.ts`
 * @returns
 */
export function getAllKeysOfTreeDefinition(treefDefintion) {
    const keys = [];
    // Hilfsfunktion für rekursive Durchsuchung des Objekts
    function recurse(currentObj, prefix = '') {
        _.forOwn(currentObj, (value, key) => {
            const fullKey = (prefix ? `${prefix}.${key}` : key).replace('.array', '').replace('.object', '');
            // Wenn der Wert ein Objekt ist (und kein Array), dann weiter rekursiv gehen
            if (_.isObject(value) && typeof value !== 'function' && key !== 'states') {
                keys.push(fullKey);
                // Wenn es ein Array oder Object ist, dann rekursiv weitergehen
                if (_.isArray(value) || _.isObject(value)) {
                    // Nur unter "array" oder "object" rekursiv weiter
                    recurse(value, fullKey);
                }
            }
            else {
                if (key === 'valFromProperty') {
                    const lastIndex = prefix.lastIndexOf('.');
                    const prefixCleared = prefix.substring(0, lastIndex);
                    keys.push(`${prefixCleared ? `${prefixCleared}.` : ''}${value}`);
                }
            }
        });
    }
    // Start der Rekursion
    recurse(treefDefintion);
    return _.uniq(keys);
}
export function getAllIdsOfTreeDefinition(treefDefintion) {
    const keys = [];
    // Hilfsfunktion für rekursive Durchsuchung des Objekts
    function recurse(currentObj, prefix = '') {
        _.forOwn(currentObj, (value, key) => {
            let fullKey = prefix ? `${prefix}.${key}` : key;
            if (Object.hasOwn(value, 'idChannel') && !_.isObject(value.idChannel)) {
                fullKey = prefix ? `${prefix}.${value.idChannel}` : value.idChannel;
            }
            else if (Object.hasOwn(value, 'id') && !_.isObject(value.id)) {
                fullKey = prefix ? `${prefix}.${value.id}` : value.id;
            }
            fullKey = fullKey.replace('.array', '').replace('.object', '');
            // Wenn der Wert ein Objekt ist (und kein Array), dann weiter rekursiv gehen
            if (_.isObject(value) && typeof value !== 'function' && key !== 'states') {
                if (!_.has(value, 'required')) {
                    keys.push(fullKey);
                }
                // Wenn es ein Array oder Object ist, dann rekursiv weitergehen
                if (_.isArray(value) || _.isObject(value)) {
                    // Nur unter "array" oder "object" rekursiv weiter
                    recurse(value, fullKey);
                }
            }
        });
    }
    // Start der Rekursion
    recurse(treefDefintion);
    return _.uniq(keys);
}
export function radioToFrequency(radioVal, adapter) {
    if (radioVal === 'ng') {
        return '2.4 GHz';
    }
    else if (radioVal === 'na') {
        return '5 GHz';
    }
    else if (radioVal === '6e') {
        return '6 GHz';
    }
    else {
        adapter.log.warn(`[myHelper.radioToFrequency] radio ${radioVal} interpreter not implemented! Please create an issue on github.`);
        return radioVal ? radioVal : null;
    }
}
export function radio_nameToFrequency(radio_nameVal, adapter) {
    if (radio_nameVal === 'wifi0' || radio_nameVal === 'ra0') {
        return '2.4 GHz';
    }
    else if (radio_nameVal === 'wifi1' || radio_nameVal === 'rai0') {
        return '5 GHz';
    }
    else if (radio_nameVal === 'wifi2') {
        return '6 GHz';
    }
    else {
        adapter.log.warn(`[myHelper.radio_nameToFrequency] radio ${radio_nameVal} interpreter not implemented! Please create an issue on github.`);
        return 'n/a';
    }
}
/**
 * Checks whether a whitelist or blacklist setting allows processing of an item
 *
 * @param isWhiteList true if the list is a whitelist, false if it is a blacklist
 * @param list whitelist or blacklist
 * @param match properties used to find the item in the list
 * @returns true if the item should be processed
 */
export function isProcessedByFilter(isWhiteList, list, match) {
    const isListed = _.some(list, match);
    return isWhiteList ? isListed : !isListed;
}
