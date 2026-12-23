// Da canvas a file immagine. Non canvas.toBlob(): Chrome lo fa nei momenti liberi della pagina, e nella WebView appena
// aperta quei momenti non arrivano (sul telefono ci metteva più di dieci secondi). toDataURL() è immediato.
export function canvasBlob(canvas, type = 'image/png', quality = undefined) {
	const data = String(canvas.toDataURL(type, quality)).split(',')[1];
	if (!data) return null;
	return new Blob([Uint8Array.from(atob(data), character => character.charCodeAt(0))], { type });
}
