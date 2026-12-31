/** Icons kept as emoji in shared lists end with a mark that asks for the colourful picture; without it the site's line icon is drawn. */
export const lineIcon = <T,>(icon: T): T => (typeof icon === 'string' ? (icon.replace(/\uFE0F/g, '') as T) : icon);
