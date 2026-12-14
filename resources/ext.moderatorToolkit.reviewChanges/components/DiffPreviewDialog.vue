<template>
	<cdx-dialog
		v-model:open="openInternal"
		class="moderator-toolkit-review-changes__preview"
		:title="dialogTitle"
		use-close-button
		:close-button-label="closeLabel"
	>
		<!--
			The slot replaces the whole Codex header, thus the close button is
			rebuilt below. The title prop stays: where a header slot is given,
			Codex labels the dialog from that prop instead of the heading.
		-->
		<template #header>
			<div class="cdx-dialog__header__title-group">
				<!-- Above the title, as in the Codex Card. -->
				<div
					v-if="flags.length"
					class="moderator-toolkit-review-changes__preview__flags"
				>
					<cdx-info-chip
						v-for="flag in flags"
						:key="flag.key"
						:icon="flag.icon"
						:status="flag.status"
					>
						{{ flag.label }}
					</cdx-info-chip>
				</div>

				<h2
					class="cdx-dialog__header__title
						moderator-toolkit-review-changes__preview__title"
				>
					{{ dialogTitle }}
				</h2>
			</div>

			<cdx-button
				class="cdx-dialog__header__close-button"
				weight="quiet"
				type="button"
				:aria-label="closeLabel"
				@click="close"
			>
				<cdx-icon :icon="cdxIconClose"></cdx-icon>
			</cdx-button>
		</template>

		<template v-if="item">
			<div class="moderator-toolkit-review-changes__preview__meta">
				<a
					class="moderator-toolkit-review-changes__preview__meta__user"
					:href="userUrl"
					target="_blank"
				>{{ item.user }}</a>

				<span class="moderator-toolkit-review-changes__preview__meta__time">
					{{ timestampFormatted }}
				</span>
			</div>

			<div class="moderator-toolkit-review-changes__preview__summary">
				<!--
					A summary too long for its two lines becomes a disclosure,
					and the arrow is the only thing the reader needs: the
					summary itself is the label. The heading level is a span
					because an edit summary is nobody's section heading.
				-->
				<cdx-accordion
					v-if="canExpandSummary"
					class="moderator-toolkit-review-changes__preview__summary__accordion"
					separation="none"
					heading-level="span"
					@toggle="isSummaryExpanded = $event"
				>
					<template #title>
						<span :class="summaryClass">{{ summaryText }}</span>
					</template>
				</cdx-accordion>

				<span
					v-else
					ref="summary"
					:class="summaryClass"
				>{{ summaryText }}</span>
			</div>

			<diff-body :item="item"></diff-body>

			<!--
				Sticky, so it holds the foot of the diff however far the reader has
				scrolled. It waits for the reader to dismiss it. The click is caught
				here because the directive renders the message with innerHTML, which
				drops a listener on the button.
			-->
			<cdx-message
				v-if="atEnd"
				class="moderator-toolkit-review-changes__preview__end"
				type="success"
				fade-in
				allow-user-dismiss
				@click="onEndClick"
			>
				<p class="moderator-toolkit-review-changes__preview__end__title">
					{{ endTitle }}
				</p>

				<p v-i18n-html="endBodyMessage"></p>
			</cdx-message>

			<!--
				What became of the last undo or thanks. Held at the foot like the end
				message. The ones that only inform have no dismiss button, as in the
				designs: nothing in them needs a second look.
			-->
			<cdx-message
				v-if="notice"
				class="moderator-toolkit-review-changes__preview__notice"
				:type="noticeType"
				:allow-user-dismiss="isDismissible"
				fade-in
				@user-dismissed="dismissNotice"
			>
				<p
					v-if="notice.type === 'cannot-undo'"
					v-i18n-html="cannotUndoMessage"
				></p>

				<template v-else>
					{{ noticeText }}
				</template>
			</cdx-message>
		</template>

		<template #footer>
			<!--
				The reason, or the confirmation of a thanks, replaces the footer
				while it is open, as in the designs. The dialog closes on the keyup
				of Escape, thus Escape stops in each panel, and leaves that panel
				only.
			-->
			<div
				v-if="isConfirming"
				class="moderator-toolkit-review-changes__preview__panel"
				@keyup.esc.stop="cancelUndo"
			>
				<h3 class="moderator-toolkit-review-changes__preview__panel__title">
					{{ undoTitleLabel }}
				</h3>

				<p class="moderator-toolkit-review-changes__preview__panel__description">
					{{ undoDescriptionLabel }}
				</p>

				<cdx-text-input
					ref="reasonInput"
					v-model="reason"
					:placeholder="undoPlaceholder"
					:aria-label="undoInputLabel"
					:disabled="isSubmitting"
					@keydown.enter="onReasonEnter"
				></cdx-text-input>

				<div class="moderator-toolkit-review-changes__preview__panel__actions">
					<cdx-button
						:disabled="isSubmitting"
						@click="cancelUndo"
					>
						{{ cancelLabel }}
					</cdx-button>

					<cdx-button
						action="progressive"
						:disabled="isSubmitting"
						@click="confirmUndo"
					>
						{{ undoLabel }}
					</cdx-button>
				</div>

				<cdx-progress-bar
					v-if="isSubmitting"
					class="moderator-toolkit-review-changes__preview__panel__progress"
					inline
					:aria-label="savingLabel"
				></cdx-progress-bar>
			</div>

			<div
				v-else-if="isThanking"
				class="moderator-toolkit-review-changes__preview__panel"
				@keyup.esc.stop="cancelThank"
			>
				<h3 class="moderator-toolkit-review-changes__preview__panel__title">
					{{ thankTitleLabel }}
				</h3>

				<p class="moderator-toolkit-review-changes__preview__panel__description">
					{{ thankDescriptionLabel }}
				</p>

				<div class="moderator-toolkit-review-changes__preview__panel__actions">
					<cdx-button
						:disabled="isSending"
						@click="cancelThank"
					>
						{{ thankCancelLabel }}
					</cdx-button>

					<cdx-button
						ref="thankConfirmButton"
						action="progressive"
						:disabled="isSending"
						@click="confirmThank"
					>
						{{ thankSendLabel }}
					</cdx-button>
				</div>

				<cdx-progress-bar
					v-if="isSending"
					class="moderator-toolkit-review-changes__preview__panel__progress"
					inline
					:aria-label="sendingLabel"
				></cdx-progress-bar>
			</div>

			<div
				v-else
				class="moderator-toolkit-review-changes__preview__bar"
			>
				<div class="moderator-toolkit-review-changes__preview__actions">
					<cdx-button
						ref="undoButton"
						:disabled="isSending"
						@click="startUndo"
					>
						<cdx-icon :icon="cdxIconEditUndo"></cdx-icon>
						{{ undoLabel }}
					</cdx-button>

					<cdx-button
						v-if="canThank"
						ref="thankButton"
						:disabled="isSending"
						@click="startThank"
					>
						<cdx-icon :icon="cdxIconSpeechBubble"></cdx-icon>
						{{ thankLabel }}
					</cdx-button>
				</div>

				<div class="moderator-toolkit-review-changes__preview__nav">
					<!--
						An icon alone, thus each button needs an accessible name. Codex
						finds the icon-only button for itself and warns without one.
					-->
					<cdx-button
						:aria-label="previousLabel"
						:disabled="!hasPrevious"
						@click="previous"
					>
						<cdx-icon :icon="cdxIconPrevious"></cdx-icon>
					</cdx-button>

					<cdx-progress-bar
						v-if="isAdvancing"
						inline
						:aria-label="loadingMoreLabel"
					></cdx-progress-bar>

					<cdx-button
						v-else
						:aria-label="nextLabel"
						:disabled="atEnd"
						@click="next"
					>
						<cdx-icon :icon="cdxIconNext"></cdx-icon>
					</cdx-button>
				</div>
			</div>
		</template>
	</cdx-dialog>
</template>

<script>
const { computed, defineComponent } = require( 'vue' );
const {
	CdxAccordion,
	CdxButton,
	CdxDialog,
	CdxIcon,
	CdxInfoChip,
	CdxMessage,
	CdxProgressBar,
	CdxTextInput
} = require( '../codex.js' );
const { utils: commonUtils } = require( 'ext.personalDashboard.common' );
const { stripMarkup } = commonUtils;
// The static variant of DateFormatter.forUser().formatTimeAndDate().
const { formatTimeAndDate } = require( 'mediawiki.DateFormatter' );
const { isHighRevertRisk, isMajorChange } = require( '../utils.js' );
const { useDiffPreview } = require( '../composables/useDiffPreview.js' );
const { useFooterPanel } = require( '../composables/useFooterPanel.js' );
const { canThank, useThank } = require( '../composables/useThank.js' );
const { historyUrl, useUndo } = require( '../composables/useUndo.js' );
const DiffBody = require( './DiffBody.vue' );
const {
	cdxIconClose,
	cdxIconEditUndo,
	cdxIconNext,
	cdxIconNotice,
	cdxIconPrevious,
	cdxIconSpeechBubble
} = require( '../icons.json' );

const TITLE_MESSAGE = 'moderator-toolkit-review-changes-preview-title';
// The end message offers a way back to the dashboard. It is a button, not a
// link, because it closes the dialog rather than going anywhere.
const CLOSE_CLASS = 'moderator-toolkit-review-changes__preview__end__close';

/**
 * The diff preview: one edit's visual diff and its metadata, with the feed as
 * the queue behind Back and Next.
 *
 * The dialog holds no state of its own beyond the summary disclosure. Which
 * edit it shows, and where that edit sits in the queue, belong to
 * useDiffPreview() so that the card can open the dialog and the URL can name
 * the edit.
 */
module.exports = defineComponent( {
	name: 'DiffPreviewDialog',
	components: {
		CdxAccordion,
		CdxButton,
		CdxDialog,
		CdxIcon,
		CdxInfoChip,
		CdxMessage,
		CdxProgressBar,
		CdxTextInput,
		DiffBody
	},
	setup() {
		const {
			atEnd,
			close,
			currentItem,
			hasPrevious,
			isAdvancing,
			isOpen,
			next,
			previous
		} = useDiffPreview();

		// Undo and Thank share the footer, so only one panel is open at a time.
		const footer = useFooterPanel( currentItem );
		const {
			cancel: cancelUndo,
			confirm: confirmUndo,
			isConfirming,
			isSubmitting,
			reason,
			start: startUndo
		} = useUndo( currentItem, footer );
		const {
			cancel: cancelThank,
			confirm: confirmThank,
			isSending,
			start: startThank
		} = useThank( currentItem, footer );

		const { notice, panel } = footer;
		const isThanking = computed( () => panel.value === 'thank' );

		function dismissNotice() {
			notice.value = null;
		}

		return {
			atEnd,
			cancelThank,
			cancelUndo,
			confirmThank,
			confirmUndo,
			dismissNotice,
			isConfirming,
			isSending,
			isSubmitting,
			isThanking,
			notice,
			panel,
			reason,
			startThank,
			startUndo,
			cdxIconSpeechBubble,
			cdxIconEditUndo,
			close,
			hasPrevious,
			isAdvancing,
			isOpen,
			item: currentItem,
			next,
			previous,
			cdxIconClose,
			cdxIconNext,
			cdxIconPrevious,
			previousLabel: mw.msg( 'moderator-toolkit-review-changes-preview-previous' ),
			closeLabel: mw.msg( 'moderator-toolkit-review-changes-preview-close' ),
			endTitle: mw.msg( 'moderator-toolkit-review-changes-preview-end-title' ),
			homeLabel: mw.msg( 'moderator-toolkit-review-changes-preview-end-home' ),
			savingLabel: mw.msg( 'moderator-toolkit-review-changes-undo-saving' ),
			loadingMoreLabel: mw.msg( 'moderator-toolkit-review-changes-preview-loading' ),
			missingCommentMessage: mw.msg( 'moderator-toolkit-review-changes-list-card-no-comment-message' ),
			nextLabel: mw.msg( 'moderator-toolkit-review-changes-preview-next' ),
			undoLabel: mw.msg( 'moderator-toolkit-review-changes-undo-button' ),
			undoTitleLabel: mw.msg( 'moderator-toolkit-review-changes-undo-title' ),
			undoDescriptionLabel: mw.msg( 'moderator-toolkit-review-changes-undo-description' ),
			undoPlaceholder: mw.msg( 'moderator-toolkit-review-changes-undo-placeholder' ),
			undoInputLabel: mw.msg( 'moderator-toolkit-review-changes-undo-input-label' ),
			cancelLabel: mw.msg( 'moderator-toolkit-review-changes-undo-cancel' ),
			thankLabel: mw.msg( 'moderator-toolkit-review-changes-thank-button' ),
			thankTitleLabel: mw.msg( 'moderator-toolkit-review-changes-thank-title' ),
			thankDescriptionLabel: mw.msg( 'moderator-toolkit-review-changes-thank-description' ),
			thankSendLabel: mw.msg( 'moderator-toolkit-review-changes-thank-send' ),
			thankCancelLabel: mw.msg( 'moderator-toolkit-review-changes-thank-cancel' ),
			sendingLabel: mw.msg( 'moderator-toolkit-review-changes-thank-sending' )
		};
	},
	data() {
		return {
			isSummaryExpanded: false,
			// Whether the summary has more than the two lines it shows.
			canExpandSummary: false
		};
	},
	computed: {
		openInternal: {
			get() {
				return this.isOpen;
			},
			set( value ) {
				// The dialog only ever reports itself closed: it is opened from
				// the card, and from the URL.
				if ( !value ) {
					this.close();
				}
			}
		},
		dialogTitle() {
			return this.item ? mw.msg( TITLE_MESSAGE, this.item.title ) : '';
		},
		// The link to recent changes is wikitext in the message, so a translator
		// owns its text too. Only the button has to be built here.
		endBodyMessage() {
			const home = document.createElement( 'button' );
			home.type = 'button';
			home.className = CLOSE_CLASS;
			home.textContent = this.homeLabel;

			return mw.message(
				'moderator-toolkit-review-changes-preview-end-body',
				// Canonical, thus it resolves on every wiki.
				'Special:RecentChanges',
				home
			);
		},
		noticeType() {
			const types = {
				success: 'success',
				thanked: 'success',
				'already-undone': 'notice',
				'already-thanked': 'notice',
				'thank-error': 'error',
				'cannot-undo': 'error',
				error: 'error'
			};

			return types[ this.notice.type ];
		},
		// The notices that only inform have no dismiss button.
		isDismissible() {
			return this.notice.type !== 'already-undone' &&
				this.notice.type !== 'already-thanked';
		},
		canThank() {
			return canThank( this.item );
		},
		noticeText() {
			switch ( this.notice.type ) {
				case 'success':
					return mw.msg( 'moderator-toolkit-review-changes-undo-success' );
				case 'already-undone':
					return mw.msg( 'moderator-toolkit-review-changes-undo-already-undone' );
				case 'thanked':
					return mw.msg( 'moderator-toolkit-review-changes-thank-success', this.notice.text );
				case 'already-thanked':
					return mw.msg( 'moderator-toolkit-review-changes-thank-already-thanked', this.notice.text );
				case 'thank-error':
					return mw.msg( 'moderator-toolkit-review-changes-thank-error', this.notice.text || '' );
				default:
					// The API's own words, where it gave any.
					return mw.msg(
						'moderator-toolkit-review-changes-undo-error',
						this.notice.text || ''
					);
			}
		},
		// The link is in the message, so a translator owns where it falls.
		cannotUndoMessage() {
			return mw.message(
				'moderator-toolkit-review-changes-undo-cannot-undo',
				historyUrl( this.item )
			);
		},
		comment() {
			return this.item ? stripMarkup( this.item.parsedcomment ) : '';
		},
		summaryText() {
			return this.comment || this.missingCommentMessage;
		},
		summaryClass() {
			const base = 'moderator-toolkit-review-changes__preview__summary__text';

			return [ base, {
				[ base + '--clamped' ]: !this.isSummaryExpanded,
				// The stand-in for a summary that is not there is not a
				// summary, so it does not read as one.
				[ base + '--missing' ]: !this.comment
			} ];
		},
		// The full time and date, not the relative time the card shows: a
		// reviewer who is about to act on an edit needs to know when it was made.
		timestampFormatted() {
			return this.item ? formatTimeAndDate( new Date( this.item.timestamp ) ) : '';
		},
		userUrl() {
			return this.item ? new mw.Title( this.item.user, mw.config.get( 'wgNamespaceIds' ).user ).getUrl() : '';
		},
		flags() {
			const flags = [];

			if ( !this.item ) {
				return flags;
			}

			if ( isHighRevertRisk( this.item ) ) {
				flags.push( {
					key: 'high-revert-risk',
					status: 'warning',
					// Codex supplies the icon for every status but notice.
					icon: null,
					label: mw.msg( 'moderator-toolkit-review-changes-high-revert-risk-label' )
				} );
			}

			if ( isMajorChange( this.item ) ) {
				flags.push( {
					key: 'major-change',
					status: 'notice',
					icon: cdxIconNotice,
					label: mw.msg( 'moderator-toolkit-review-changes-major-changes-label' )
				} );
			}

			return flags;
		}
	},
	methods: {
		/**
		 * Undo on Enter, unless the key picks a candidate in an input method
		 * editor. Safari ends the composition before this event, but gives the
		 * key code 229.
		 *
		 * @param {KeyboardEvent} event
		 */
		onReasonEnter( event ) {
			if ( event.isComposing || event.keyCode === 229 ) {
				return;
			}

			event.preventDefault();
			this.confirmUndo();
		},
		/**
		 * Close the dialog where the end message's own button was pressed.
		 *
		 * @param {MouseEvent} event
		 */
		onEndClick( event ) {
			if ( event.target.closest( '.' + CLOSE_CLASS ) ) {
				this.close();
			}
		},
		/**
		 * Whether the summary runs past the two lines the dialog shows, and so
		 * belongs in a disclosure. A summary that fits is plain text with no
		 * arrow beside it.
		 *
		 * Only the plain-text branch carries the ref, which is what makes this
		 * work: every edit renders there first, and moves into the accordion
		 * only once it has been measured.
		 */
		measureSummary() {
			const element = this.$refs.summary;

			if ( !element || this.isSummaryExpanded ) {
				return;
			}

			this.canExpandSummary = element.scrollHeight > element.clientHeight;
		}
	},
	watch: {
		panel( value, previous ) {
			// The reader types straight away, and finds the button again where
			// they left it.
			this.$nextTick( () => {
				const refs = this.$refs;
				let target;
				if ( value === 'undo' ) {
					target = refs.reasonInput;
				} else if ( value === 'thank' ) {
					target = refs.thankConfirmButton;
				} else {
					target = previous === 'thank' ? refs.thankButton : refs.undoButton;
				}
				const element = target && ( target.focus ? target : target.$el );

				if ( element && element.focus ) {
					element.focus();
				}
			} );
		},
		item() {
			// Each edit's summary is read from the top.
			this.isSummaryExpanded = false;
			this.canExpandSummary = false;
			this.$nextTick( this.measureSummary );
		}
	},
	mounted() {
		// The dialog is built before any edit opens in it, so the watcher above
		// covers the usual case. This covers a dialog built with one already
		// open, which a deep link can do.
		this.$nextTick( this.measureSummary );
	},
	updated() {
		this.measureSummary();
	}
} );
</script>

<style lang="less">
@import 'mediawiki.skin.variables.less';

.moderator-toolkit-review-changes__preview.cdx-dialog {
	// Wider than the Codex default of @size-3200. A visual diff that carries
	// change descriptions puts them in a sidebar of their own, and the Codex
	// width leaves too little beside it for the diff itself.
	max-width: @size-4000;

	// Codex lays the header out with .cdx-dialog__header--default, which it
	// adds only where it builds the header itself. A header slot must thus lay
	// itself out. These are that rule: with the title group beside it, which
	// takes the free space, the close button goes to the end of the row.
	.cdx-dialog__header {
		display: flex;
		align-items: baseline;
		justify-content: flex-end;
		box-sizing: border-box;
		width: @size-full;
		// Codex shows the two dividers only when the body scrolls. Here they
		// show always, so the frame of the dialog does not change from edit to
		// edit.
		border-bottom: @border-width-base @border-style-base @border-color-subtle;
	}

	.cdx-dialog__footer {
		border-top: @border-width-base @border-style-base @border-color-subtle;
	}
}

.moderator-toolkit-review-changes__preview {
	&__meta,
	&__flags,
	&__summary {
		margin-bottom: @spacing-50;
	}

	// The editor on the left, the time on the right.
	&__meta {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: @spacing-25;
		color: @color-subtle;
	}

	// The editor is a link like any other, thus it keeps the link colour. The
	// metadata row around it is subtle, so the colour has to be set again here.
	&__meta__user {
		color: @color-link;
		font-weight: @font-weight-bold;
	}

	&__flags {
		display: flex;
		flex-wrap: wrap;
		gap: @spacing-25;
	}

	// An edit summary is the editor's own words, set apart from the dialog's.
	&__summary__text {
		color: @color-subtle;
		font-style: italic;
	}

	// Nobody wrote this one, so it is the dialog speaking after all.
	&__summary__text--missing {
		color: @color-base;
		font-style: normal;
	}

	// No chrome of its own: separation="none" takes the border, and this takes
	// the horizontal padding, so the summary stays in the same text column as
	// the metadata above it and only the arrow sits outside it.
	// The summary is the whole disclosure: it fills the title, and Codex leaves
	// the content element out entirely for an empty default slot.
	// The top padding goes too, so the summary sits as close to the metadata as
	// a summary that fits in its two lines.
	&__summary__accordion.cdx-accordion > summary {
		padding-top: @spacing-0;
		padding-right: @spacing-0;
		padding-left: @spacing-0;
	}

	&__summary__text--clamped {
		display: -webkit-box;
		line-clamp: 2;
		overflow: hidden;
		-webkit-line-clamp: 2;
		// Non-standard but still implemented by browsers.
		// Without this, line-clamp does not work.
		-webkit-box-orient: vertical;
	}

	// The actions on the edit at the start of the row, and the steps through
	// the queue at the end.
	&__bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: @spacing-50;
		width: @size-full;
	}

	// The actions share the width the steps leave, as in the designs.
	&__actions {
		display: flex;
		flex: 1;
		gap: @spacing-50;

		.cdx-button {
			flex: 1;
		}
	}

	&__nav {
		display: flex;
		align-items: center;
		gap: @spacing-50;
	}

	// Takes the whole footer, in place of the row above.
	&__panel {
		width: @size-full;
	}

	&__panel__title {
		margin: 0 0 @spacing-50;
		font-size: @font-size-large;
	}

	&__panel__description {
		margin: 0 0 @spacing-75;
	}

	&__panel__progress {
		margin-top: @spacing-75;
	}

	&__panel__actions {
		display: flex;
		justify-content: flex-end;
		gap: @spacing-50;
		margin-top: @spacing-75;

		// Stacked on a narrow screen, with the one that confirms first, as in the
		// mobile design.
		@media ( max-width: @max-width-breakpoint-mobile ) {
			flex-direction: column-reverse;

			.cdx-button {
				width: @size-full;
			}
		}
	}

	// The body scrolls, thus the message holds the foot of it rather than
	// riding away under the diff. Named with the Codex classes as well, to
	// beat two rules of theirs that carry the weight of a lone class or more.
	& &__end.cdx-message,
	& &__notice.cdx-message {
		position: sticky;
		bottom: 0;
		// The diff makes stacking contexts of its own.
		z-index: @z-index-above-content;
		margin-top: @spacing-50;
		// The dialog body takes the padding off its last child, so that ordinary
		// content does not add to the body's own padding. This message is not
		// ordinary content: it is a box with a border, thus it keeps the padding
		// .cdx-message gives it on the other three sides.
		padding-bottom: @spacing-75;
	}

	&__end__title {
		margin: 0;
		font-weight: @font-weight-bold;
	}

	// A button, because it closes the dialog rather than going anywhere, but it
	// reads as the link beside it.
	&__end__close {
		border: 0;
		background-color: @background-color-transparent;
		padding: 0;
		color: @color-link;
		font-family: inherit;
		font-size: inherit;
		cursor: @cursor-base--hover;

		&:hover {
			text-decoration: underline;
		}
	}
}
</style>
