import { init } from "@plausible-analytics/tracker";

/**
 * Runs in the visitor's browser, inlined by `trackerFragment`, which writes the
 * settings as `data-*` attributes on the script element.
 */
const script = document.currentScript;

if (script instanceof HTMLScriptElement) {
	const { domain, api, outboundLinks, fileDownloads, fileExtensions, formSubmissions, hashRouting } = script.dataset;
	if (domain && api) {
		const extensions = fileExtensions ? fileExtensions.split(",") : [];
		init({
			domain,
			endpoint: api,
			outboundLinks: outboundLinks === "true",
			fileDownloads: fileDownloads === "true" && (extensions.length > 0 ? { fileExtensions: extensions } : true),
			formSubmissions: formSubmissions === "true",
			hashBasedRouting: hashRouting === "true",
		});
	}
}
