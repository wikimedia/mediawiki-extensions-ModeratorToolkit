/**
 * @file visualDiff.js
 *
 * The VisualEditor side of the diff preview, kept out of the components.
 *
 * A visual diff exists only as client-side VisualEditor code: no API and no
 * REST route returns one, so there is nothing to fetch and render. What this
 * file does instead is what Special:Diff's own visual toggle does
 * (ve.init.mw.DiffPage.init.js): load VisualEditor, ask mw.libs.ve.diffLoader
 * for a generator over the two revisions, and build a ve.ui.DiffElement from
 * it.
 *
 * VisualEditor is close to a megabyte, and most readers of the dashboard never
 * open a preview, so nothing here is a dependency of the module. The modules
 * load on the first open, through mw.loader.using.
 */

// What DiffPage.init loads for the same job. diffLoader alone is not enough:
// the generator parses Parsoid HTML through ve.init.mw.ArticleTarget, and the
// MediaWiki node types (templates, references, images) must be registered or
// every one of them diffs as alien HTML.
const MODULES = [
	'ext.visualEditor.diffLoader',
	'ext.visualEditor.articleTarget',
	'ext.visualEditor.mwmeta'
];

/**
 * Whether this wiki can show a visual diff at all.
 *
 * False on a wiki with no VisualEditor, where the card keeps its link to the
 * full diff page instead of opening a preview.
 *
 * @return {boolean}
 */
function isSupported() {
	return !!mw.loader.getState( 'ext.visualEditor.diffLoader' );
}

/**
 * Whether a feed item is one a visual diff can be built for.
 *
 * A page creation has no parent revision to compare against, and VisualEditor
 * declines those too (T338388). Everything else is attempted: the content
 * model of the page is not in the feed item, so an unsupported one surfaces as
 * a failed build rather than a check here.
 *
 * @param {Object} item A feed item.
 * @return {boolean}
 */
function canPreview( item ) {
	return !!item && item.old_revid !== null && item.old_revid !== undefined;
}

/**
 * Build the visual diff between a feed item's revision and its parent.
 *
 * @param {Object} item A feed item.
 * @return {Promise<Object>} Resolves to a ve.ui.DiffElement. Rejects where
 *   VisualEditor fails to load, a revision fails to fetch, or the diff fails
 *   to build.
 */
function createDiffElement( item ) {
	const config = mw.config.get( 'wgVisualEditorConfig' ) || {};
	const plugins = ( config.pluginModules || [] ).filter( mw.loader.getState );
	const modulePromise = mw.loader.using( MODULES.concat( plugins ) );

	return modulePromise
		// The generator takes the same promise, so it waits on one load rather
		// than starting a second.
		.then( () => mw.libs.ve.diffLoader.getVisualDiffGeneratorPromise(
			item.old_revid,
			item.revid,
			modulePromise,
			item.title,
			item.title
		) )
		.then( ( generator ) => {
			// Synchronous and CPU-bound. ve.dm.VisualDiff gives up after its
			// own timeout and says so in the element, so a slow diff still
			// renders. `ve` is VisualEditor's own global, which exists only
			// once the modules above have loaded.
			const diffElement = new window.ve.ui.DiffElement( generator(), {
				classes: [ 'moderator-toolkit-review-changes__diff' ]
			} );

			// The diff is article content, and reads as article content.
			diffElement.$document.addClass( 'mw-parser-output content' );

			// A fragment link inside the diff points at the article, not at
			// the dashboard. The prefix keeps the ids it rewrites apart from
			// anything else on the page.
			mw.libs.ve.fixFragmentLinks(
				diffElement.$document[ 0 ],
				mw.Title.newFromText( item.title ),
				'moderator-toolkit-visualdiff-'
			);

			return diffElement;
		} );
}

module.exports = { canPreview, createDiffElement, isSupported };
