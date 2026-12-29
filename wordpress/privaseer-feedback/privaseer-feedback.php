<?php
/**
 * Plugin Name: Privaseer Extension Feedback
 * Description: Lists feedback sent from the browser extension and emails new messages.
 * Version: 1.0.0
 * Author: Privaseer
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

const PSF_DEFAULT_EMAIL = 'privaseer.hostinger@gmail.com';

function psf_settings() {
	return wp_parse_args(
		get_option( 'psf_settings', array() ),
		array( 'url' => '', 'key' => '', 'email' => PSF_DEFAULT_EMAIL )
	);
}

/** Returns the list of items, newest first, or a WP_Error. */
function psf_fetch( $fresh = false ) {
	$s = psf_settings();
	if ( '' === $s['url'] || '' === $s['key'] ) {
		return new WP_Error( 'psf_setup', 'Add the feedback address and key below to start.' );
	}
	$cached = get_transient( 'psf_items' );
	if ( ! $fresh && is_array( $cached ) ) {
		return $cached;
	}
	$res = wp_remote_get( $s['url'], array( 'timeout' => 15, 'headers' => array( 'x-feedback-key' => $s['key'] ) ) );
	if ( is_wp_error( $res ) ) {
		return new WP_Error( 'psf_network', 'Could not reach the server. Please try again.' );
	}
	$code = wp_remote_retrieve_response_code( $res );
	$body = json_decode( wp_remote_retrieve_body( $res ), true );
	if ( 200 !== $code || ! isset( $body['items'] ) || ! is_array( $body['items'] ) ) {
		return new WP_Error( 'psf_response', sprintf( 'The server refused the request (%d). Check the address and key.', $code ) );
	}
	set_transient( 'psf_items', $body['items'], 10 * MINUTE_IN_SECONDS );
	return $body['items'];
}

function psf_field( $item, $name ) {
	return isset( $item[ $name ] ) && is_scalar( $item[ $name ] ) ? (string) $item[ $name ] : '';
}

function psf_time( $item ) {
	return (int) strtotime( psf_field( $item, 'created_at' ) );
}

function psf_date( $item ) {
	return wp_date( 'j M Y, H:i', psf_time( $item ) );
}

/** Emails anything newer than the last message already sent. */
function psf_check_new() {
	$items = psf_fetch( true );
	if ( is_wp_error( $items ) ) {
		return $items;
	}
	$newest = $items ? psf_time( $items[0] ) : 0;
	$last   = get_option( 'psf_last_sent' );

	// First run: remember where we are instead of emailing old messages.
	if ( false === $last ) {
		update_option( 'psf_last_sent', $newest, false );
		return 0;
	}
	$new = array_filter( $items, function ( $item ) use ( $last ) {
		return psf_time( $item ) > (int) $last;
	} );
	if ( ! $new ) {
		return 0;
	}

	$lines = array();
	foreach ( array_slice( $new, 0, 20 ) as $item ) {
		$lines[] = psf_date( $item ) . ' | ' . psf_field( $item, 'domain' ) . ' | version ' . psf_field( $item, 'extension_version' ) . ' | ' . psf_field( $item, 'browser_version' );
		$lines[] = psf_field( $item, 'feedback_text' );
		$lines[] = '';
	}
	if ( count( $new ) > 20 ) {
		$lines[] = sprintf( 'And %d more.', count( $new ) - 20 );
	}
	$lines[] = 'All feedback: ' . admin_url( 'admin.php?page=privaseer-feedback' );

	$subject = sprintf( '[Privaseer feedback] %d new', count( $new ) );
	if ( wp_mail( psf_settings()['email'], $subject, implode( "\n", $lines ) ) ) {
		update_option( 'psf_last_sent', $newest, false );
		return count( $new );
	}
	return new WP_Error( 'psf_mail', 'The email could not be sent. It will be tried again.' );
}

add_filter( 'cron_schedules', function ( $schedules ) {
	$schedules['psf_five_minutes'] = array( 'interval' => 5 * MINUTE_IN_SECONDS, 'display' => 'Every five minutes' );
	return $schedules;
} );
add_action( 'psf_check', 'psf_check_new' );
add_action( 'init', function () {
	if ( ! wp_next_scheduled( 'psf_check' ) ) {
		wp_schedule_event( time() + MINUTE_IN_SECONDS, 'psf_five_minutes', 'psf_check' );
	}
} );
register_deactivation_hook( __FILE__, function () {
	wp_clear_scheduled_hook( 'psf_check' );
} );

add_action( 'admin_menu', function () {
	$count = 0;
	$items = get_transient( 'psf_items' );
	$seen  = (int) get_user_meta( get_current_user_id(), 'psf_seen', true );
	if ( is_array( $items ) ) {
		foreach ( $items as $item ) {
			$count += psf_time( $item ) > $seen ? 1 : 0;
		}
	}
	$label = 'Extension Feedback';
	if ( $count ) {
		$label .= ' <span class="awaiting-mod"><span class="pending-count">' . (int) $count . '</span></span>';
	}
	add_menu_page( 'Extension Feedback', $label, 'manage_options', 'privaseer-feedback', 'psf_page', 'dashicons-testimonial', 26 );
} );

add_action( 'admin_post_psf_save', function () {
	if ( ! current_user_can( 'manage_options' ) ) {
		wp_die( 'Not allowed.' );
	}
	check_admin_referer( 'psf_save' );
	$s     = psf_settings();
	$url   = esc_url_raw( trim( wp_unslash( $_POST['url'] ?? '' ) ), array( 'https' ) );
	$key   = sanitize_text_field( wp_unslash( $_POST['key'] ?? '' ) );
	$email = sanitize_email( wp_unslash( $_POST['email'] ?? '' ) );

	// A blank key box keeps the saved key, unless the address changed.
	if ( '' === $key && $url === $s['url'] ) {
		$key = $s['key'];
	}
	update_option( 'psf_settings', array( 'url' => $url, 'key' => $key, 'email' => $email ? $email : PSF_DEFAULT_EMAIL ), false );
	delete_transient( 'psf_items' );
	psf_check_new();
	wp_safe_redirect( admin_url( 'admin.php?page=privaseer-feedback&saved=1' ) );
	exit;
} );

add_action( 'admin_post_psf_check', function () {
	if ( ! current_user_can( 'manage_options' ) ) {
		wp_die( 'Not allowed.' );
	}
	check_admin_referer( 'psf_check' );
	$result = psf_check_new();
	$notice = is_wp_error( $result ) ? $result->get_error_message() : sprintf( 'Checked. %d new message(s) emailed.', $result );
	set_transient( 'psf_notice', $notice, MINUTE_IN_SECONDS );
	wp_safe_redirect( admin_url( 'admin.php?page=privaseer-feedback' ) );
	exit;
} );

function psf_page() {
	if ( ! current_user_can( 'manage_options' ) ) {
		return;
	}
	$items  = psf_fetch( true );
	$s      = psf_settings();
	$seen   = (int) get_user_meta( get_current_user_id(), 'psf_seen', true );
	$notice = get_transient( 'psf_notice' );
	delete_transient( 'psf_notice' );

	echo '<div class="wrap"><h1>Extension Feedback</h1>';
	if ( $notice ) {
		echo '<div class="notice notice-info"><p>' . esc_html( $notice ) . '</p></div>';
	}
	if ( is_wp_error( $items ) ) {
		echo '<div class="notice notice-warning"><p>' . esc_html( $items->get_error_message() ) . '</p></div>';
	} else {
		echo '<p>Newest first. New messages are emailed to ' . esc_html( $s['email'] ) . '.</p>';
		echo '<table class="wp-list-table widefat striped"><thead><tr><th style="width:140px">Date</th><th>Message</th><th style="width:220px">Website</th><th style="width:80px">Version</th><th style="width:110px">Browser</th></tr></thead><tbody>';
		if ( ! $items ) {
			echo '<tr><td colspan="5">No feedback yet.</td></tr>';
		}
		foreach ( $items as $item ) {
			$url  = esc_url( psf_field( $item, 'url' ), array( 'http', 'https' ) );
			$site = esc_html( psf_field( $item, 'domain' ) );
			echo '<tr' . ( psf_time( $item ) > $seen ? ' style="font-weight:600"' : '' ) . '>';
			echo '<td>' . esc_html( psf_date( $item ) ) . '</td>';
			echo '<td style="white-space:pre-wrap">' . esc_html( psf_field( $item, 'feedback_text' ) ) . '</td>';
			echo '<td>' . ( $url ? '<a href="' . $url . '" target="_blank" rel="noopener noreferrer nofollow">' . $site . '</a>' : $site ) . '</td>';
			echo '<td>' . esc_html( psf_field( $item, 'extension_version' ) ) . '</td>';
			echo '<td>' . esc_html( psf_field( $item, 'browser_version' ) ) . '</td></tr>';
		}
		echo '</tbody></table>';
		if ( $items ) {
			update_user_meta( get_current_user_id(), 'psf_seen', psf_time( $items[0] ) );
		}
		echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '" style="margin-top:12px"><input type="hidden" name="action" value="psf_check">';
		wp_nonce_field( 'psf_check' );
		submit_button( 'Check now', 'secondary', 'submit', false );
		echo '</form>';
	}

	echo '<h2>Settings</h2><form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '"><input type="hidden" name="action" value="psf_save">';
	wp_nonce_field( 'psf_save' );
	echo '<table class="form-table">';
	echo '<tr><th><label for="psf-url">Feedback address</label></th><td><input id="psf-url" name="url" type="url" class="regular-text" value="' . esc_attr( $s['url'] ) . '"></td></tr>';
	echo '<tr><th><label for="psf-key">Read key</label></th><td><input id="psf-key" name="key" type="password" class="regular-text" autocomplete="new-password" placeholder="' . ( $s['key'] ? 'Saved. Leave blank to keep it.' : '' ) . '"></td></tr>';
	echo '<tr><th><label for="psf-email">Send alerts to</label></th><td><input id="psf-email" name="email" type="email" class="regular-text" value="' . esc_attr( $s['email'] ) . '"></td></tr>';
	echo '</table>';
	submit_button( 'Save' );
	echo '</form></div>';
}
