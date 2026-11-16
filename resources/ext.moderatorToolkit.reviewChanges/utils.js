const PERSONALIZE_OPTION_NAME = 'moderatortoolkit-reviewchanges-personalize';

// A change of more than this many bytes is a major change.
const MAJOR_CHANGE_DELTA = 1000;

// Start of the origin parameter that the diff link carries. The diff page reads
// the parameter for the diff-health-metrics instrument, to record that the
// reader came from the dashboard and from which feed (T421397). See
// ext.wikimediaEvents.diff, which keeps a known set of values and drops the rest.
const ORIGIN_PREFIX = 'personaldashboard-';

/**
 * @return {boolean} Whether the feed follows the interests of the user
 */
function isPersonalized() {
	const value = mw.user.options.get( PERSONALIZE_OPTION_NAME, false );
	return value === true || value === 1 || value === '1';
}

/**
 * Save the setting for the user, then use it on this page.
 *
 * @param {boolean} value
 * @return {Promise<void>} Rejects when the setting does not save
 */
async function savePersonalized( value ) {
	const optionValue = value ? '1' : '0';
	await new mw.Api().saveOption( PERSONALIZE_OPTION_NAME, optionValue );
	mw.user.options.set( PERSONALIZE_OPTION_NAME, optionValue );
}

/**
 * The URL of the full diff page for a feed item.
 *
 * The card links here, and the preview dialog links here from every state it
 * cannot show a diff in, so the reader always has the real diff to fall back
 * on.
 *
 * @param {Object} item A feed item.
 * @return {string}
 */
function diffUrl( item ) {
	const params = { diff: item.revid };

	// Null on a page creation, which has no parent to diff against.
	if ( item.old_revid !== null && item.old_revid !== undefined ) {
		params.oldid = item.old_revid;
	}

	params.origin = ORIGIN_PREFIX + item.feedorigin;

	return new mw.Title( item.title ).getUrl( params );
}

/**
 * Whether the edit changed more bytes than a major change takes.
 *
 * @param {Object} item A feed item.
 * @return {boolean}
 */
function isMajorChange( item ) {
	return Math.abs( item.newlen - item.oldlen ) > MAJOR_CHANGE_DELTA;
}

/**
 * Whether the edit reaches the wiki's own high-risk threshold.
 *
 * The threshold is resolved server-side. It is absent where the wiki
 * configured none, and then no edit is high risk.
 *
 * @param {Object} item A feed item.
 * @return {boolean}
 */
function isHighRevertRisk( item ) {
	const threshold = mw.config.get( 'wgModeratorToolkitReviewChangesHighRevertRiskThreshold' );
	if ( !threshold ) {
		return false;
	}

	const score = ( ( item.oresscores || {} )[ threshold.model ] || {} )[ threshold.class ];

	return typeof score === 'number' && score >= threshold.min;
}

/**
 * Whether the diff preview is on for this page load.
 *
 * Trusts the server's own resolution rather than reading the request parameter
 * again here, so client and server cannot disagree about whether the preview
 * is on.
 *
 * @return {boolean}
 */
function isPreviewEnabled() {
	return mw.config.get( 'wgModeratorToolkitReviewChangesDiffPreview', false ) === true;
}

module.exports = {
	diffUrl,
	isHighRevertRisk,
	isMajorChange,
	isPersonalized,
	isPreviewEnabled,
	savePersonalized
};
