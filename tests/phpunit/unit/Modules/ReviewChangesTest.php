<?php

declare( strict_types = 1 );

namespace MediaWiki\Extension\ModeratorToolkit\Tests\Unit\Modules;

use MediaWiki\Config\Config;
use MediaWiki\Config\HashConfig;
use MediaWiki\Context\IContextSource;
use MediaWiki\Extension\ModeratorToolkit\Modules\ReviewChanges;
use MediaWiki\Extension\PersonalDashboard\Feed\IRevisionScoreLookup;
use MediaWiki\Message\Message;
use MediaWiki\Request\FauxRequest;
use MediaWikiUnitTestCase;
use Wikimedia\TestingAccessWrapper;

/**
 * The module builds no feed of its own; the client reads it from the
 * endpoint. All it hands the client is the wiki's high-risk threshold,
 * which the card needs to decide whether to flag an edit, and whether the diff
 * preview is on for this page load.
 *
 * Deliberately free of any ORES type, so it runs where ORES is not installed —
 * which includes CI, since ModeratorToolkit does not require it.
 *
 * @covers \MediaWiki\Extension\ModeratorToolkit\Modules\ReviewChanges
 */
class ReviewChangesTest extends MediaWikiUnitTestCase {

	private function newModule(
		?array $threshold,
		array $query = [],
		?Config $config = null
	): ReviewChanges {
		$scoreLookup = $this->createMock( IRevisionScoreLookup::class );
		$scoreLookup->method( 'getHighRiskThreshold' )->willReturn( $threshold );

		$context = $this->createMock( IContextSource::class );
		$context->method( 'getRequest' )->willReturn( new FauxRequest( $query ) );
		$context->method( 'msg' )->willReturnCallback( function ( $key ) {
			$message = $this->createMock( Message::class );
			$message->method( 'text' )->willReturn( 'text-' . $key );
			$message->method( 'parse' )->willReturn( 'parse-' . $key );
			return $message;
		} );

		return new ReviewChanges( $context, $scoreLookup, $config ?? new HashConfig( [] ) );
	}

	public function testHandsTheCardTheWikisThreshold() {
		$threshold = [
			'model' => 'revertrisklanguageagnostic',
			'class' => 'true',
			'min' => 0.95,
		];

		$this->assertSame(
			$threshold,
			$this->newModule( $threshold )->getJsConfigVars()['wgModeratorToolkitReviewChangesHighRevertRiskThreshold']
		);
	}

	public function testSaysNothingWhereTheWikiConfiguredNoThreshold() {
		// The card reads this as "make no check", rather than flagging nothing
		// because every score fell below an invented default.
		$this->assertNull(
			$this->newModule( null )->getJsConfigVars()['wgModeratorToolkitReviewChangesHighRevertRiskThreshold']
		);
	}

	public function testKeepsTheDiffPreviewOffWithoutItsRequestParameter() {
		$this->assertFalse(
			$this->newModule( null )->getJsConfigVars()['wgModeratorToolkitReviewChangesDiffPreview']
		);
	}

	public function testTurnsTheDiffPreviewOnFromTheRequest() {
		// The preview is not ready for every reader, so it is only on where
		// the URL asks for it.
		$this->assertTrue(
			$this->newModule( null, [ 'diffpreview' => '1' ] )
				->getJsConfigVars()['wgModeratorToolkitReviewChangesDiffPreview']
		);
	}

	public function testReadsTheDiffPreviewParameterAsABoolean() {
		$this->assertFalse(
			$this->newModule( null, [ 'diffpreview' => '0' ] )
				->getJsConfigVars()['wgModeratorToolkitReviewChangesDiffPreview']
		);
	}

	public function testOffersNoThanksWhereThanksIsNotInstalled() {
		// Its settings are not defined without it.
		$this->assertNull(
			$this->newModule( null )->getJsConfigVars()['wgModeratorToolkitReviewChangesThanks']
		);
	}

	public function testHandsTheCardTheThanksSettings() {
		$config = new HashConfig( [
			'ThanksConfirmationRequired' => false,
			'ThanksSendToBots' => true,
		] );

		$this->assertSame(
			[ 'confirmationRequired' => false, 'sendToBots' => true ],
			$this->newModule( null, [], $config )->getJsConfigVars()['wgModeratorToolkitReviewChangesThanks']
		);
	}

	public function testNamesItsHeaderMessage() {
		$module = TestingAccessWrapper::newFromObject( $this->newModule( null ) );

		$this->assertSame(
			'text-moderator-toolkit-review-changes-header',
			$module->getHeaderText()
		);
	}

	public function testRendersTheNoJsFallbackFooter() {
		$module = TestingAccessWrapper::newFromObject( $this->newModule( null ) );

		$footer = $module->getFooter();

		$this->assertStringContainsString( 'personal-dashboard-module-no-js-fallback', $footer );
		$this->assertStringContainsString(
			'parse-moderator-toolkit-review-changes-footer-preamble',
			$footer
		);
	}

	public function testLoadsTheStylesThatHideTheFooterUpfront() {
		$module = TestingAccessWrapper::newFromObject( $this->newModule( null ) );

		$this->assertSame(
			[ 'ext.moderatorToolkit.reviewChanges.styles' ],
			$module->getModuleStyles()
		);
	}

	public function testLoadsTheReviewChangesModuleOnly() {
		$module = TestingAccessWrapper::newFromObject( $this->newModule( null ) );

		$this->assertSame( [ 'ext.moderatorToolkit.reviewChanges' ], $module->getModules() );
	}

	public function testShowsTheFeedProgressBarWhileTheIslandLoads() {
		$module = TestingAccessWrapper::newFromObject( $this->newModule( null ) );

		$this->assertStringContainsString( 'cdx-progress-bar--inline', $module->getLoadingMarkup() );
	}

	public function testDeclaresHeaderMenuSoTheFrameEmitsAHeaderMountSlot() {
		$module = $this->newModule( null );

		$this->assertTrue(
			TestingAccessWrapper::newFromObject( $module )->hasHeaderMenu(),
			'the module needs a header slot for its overflow menu (T433725)'
		);
	}
}
