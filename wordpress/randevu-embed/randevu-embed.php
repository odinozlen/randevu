<?php
/**
 * Plugin Name:       Randevu Embed
 * Plugin URI:        https://github.com/odinozlen/randevu
 * Description:       Shows your randevu booking page (Google Calendar + Meet) inside posts and pages with the [randevu] shortcode.
 * Version:           1.0.1
 * Requires at least: 5.0
 * Requires PHP:      7.2
 * Author:            Odin Enes Özlen
 * License:           MIT
 * License URI:       https://opensource.org/licenses/MIT
 * Text Domain:       randevu-embed
 */

if (!defined('ABSPATH')) {
    exit;
}

const RANDEVU_EMBED_OPTION = 'randevu_embed_url';

/** Booking page address: from the shortcode, or the one saved under Settings → Randevu. */
function randevu_embed_base_url($url = '') {
    return randevu_embed_clean_url($url ? $url : get_option(RANDEVU_EMBED_OPTION, ''));
}

/** An http(s) address without a trailing slash, or '' for anything else. */
function randevu_embed_clean_url($url) {
    $url = untrailingslashit(esc_url_raw(trim((string) $url), array('http', 'https')));
    return preg_match('#^https?://[^/\s]+#i', $url) ? $url : '';
}

/**
 * [randevu]                                  → the booking page inside the post
 * [randevu type="button" text="Book a call"] → a button that opens it in a popup
 * [randevu url="https://book.example.com"]   → another booking page than the saved one
 * [randevu height="800"]                     → starting height of the inline version
 */
function randevu_embed_shortcode($atts) {
    $a = shortcode_atts(
        array(
            'url'    => '',
            'type'   => 'inline',
            'text'   => __('Book a call', 'randevu-embed'),
            'height' => '700',
            'class'  => '',
        ),
        $atts,
        'randevu'
    );
    $base = randevu_embed_base_url($a['url']);
    if (!$base) {
        return current_user_can('manage_options')
            ? '<p><strong>Randevu:</strong> ' . esc_html__('Set your booking page address under Settings → Randevu, or add url="…" to the shortcode.', 'randevu-embed') . '</p>'
            : '';
    }
    // The script is loaded once; every element names its own booking page, so several pages can be mixed.
    wp_enqueue_script('randevu-embed', $base . '/embed.js', array(), null, array('in_footer' => true, 'strategy' => 'async'));

    if ($a['type'] === 'button') {
        $class = trim('wp-block-button__link wp-element-button randevu-button ' . randevu_embed_class_list($a['class']));
        return '<div class="wp-block-button"><a href="' . esc_url($base . '/') . '" class="' . esc_attr($class) . '" data-randevu-popup data-randevu-url="' . esc_url($base) . '">' . esc_html($a['text']) . '</a></div>';
    }
    return '<div class="randevu-inline" data-randevu-inline data-randevu-url="' . esc_url($base) . '" data-height="' . esc_attr(absint($a['height'])) . '"></div>';
}

/** Keeps only valid CSS class names from a space separated list. */
function randevu_embed_class_list($list) {
    return implode(' ', array_filter(array_map('sanitize_html_class', preg_split('/\s+/', (string) $list))));
}
add_shortcode('randevu', 'randevu_embed_shortcode');

// ---------- Settings → Randevu ----------

function randevu_embed_settings_init() {
    register_setting('randevu_embed', RANDEVU_EMBED_OPTION, array(
        'type'              => 'string',
        'sanitize_callback' => 'randevu_embed_sanitize_setting',
        'default'           => '',
    ));
}
add_action('admin_init', 'randevu_embed_settings_init');

/** Saves only http(s) addresses; anything else keeps the old value and shows an error. */
function randevu_embed_sanitize_setting($value) {
    $clean = randevu_embed_clean_url($value);
    if ($clean === '' && trim((string) $value) !== '') {
        add_settings_error(RANDEVU_EMBED_OPTION, 'randevu_embed_url', esc_html__('Please enter the full address of your booking page, starting with https://', 'randevu-embed'));
        return get_option(RANDEVU_EMBED_OPTION, '');
    }
    return $clean;
}

function randevu_embed_menu() {
    add_options_page('Randevu', 'Randevu', 'manage_options', 'randevu-embed', 'randevu_embed_settings_page');
}
add_action('admin_menu', 'randevu_embed_menu');

function randevu_embed_settings_page() {
    if (!current_user_can('manage_options')) {
        return;
    }
    $url = get_option(RANDEVU_EMBED_OPTION, '');
    ?>
    <div class="wrap">
        <h1>Randevu</h1>
        <form method="post" action="options.php">
            <?php settings_fields('randevu_embed'); ?>
            <table class="form-table" role="presentation">
                <tr>
                    <th scope="row"><label for="randevu_embed_url"><?php esc_html_e('Booking page address', 'randevu-embed'); ?></label></th>
                    <td>
                        <input type="url" id="randevu_embed_url" name="<?php echo esc_attr(RANDEVU_EMBED_OPTION); ?>" value="<?php echo esc_attr($url); ?>" class="regular-text" placeholder="https://randevu.example.workers.dev">
                        <p class="description"><?php esc_html_e('The address of your deployed randevu page.', 'randevu-embed'); ?></p>
                    </td>
                </tr>
            </table>
            <?php submit_button(); ?>
        </form>
        <h2><?php esc_html_e('How to use', 'randevu-embed'); ?></h2>
        <p><?php esc_html_e('Add a Shortcode block (or type it in the classic editor):', 'randevu-embed'); ?></p>
        <p><code>[randevu]</code> — <?php esc_html_e('the booking page inside the post', 'randevu-embed'); ?></p>
        <p><code>[randevu type="button" text="Book a call"]</code> — <?php esc_html_e('a button that opens it in a popup', 'randevu-embed'); ?></p>
        <p><?php
            $site = wp_parse_url(home_url());
            $host = $site['scheme'] . '://' . $site['host'] . (isset($site['port']) ? ':' . $site['port'] : '');
            printf(
                /* translators: %s: this site's address */
                esc_html__('Your booking page must allow this site: put %s in EMBED_ORIGINS in its wrangler.jsonc and deploy again.', 'randevu-embed'),
                '<code>' . esc_html($host) . '</code>'
            );
        ?></p>
    </div>
    <?php
}

function randevu_embed_action_links($links) {
    array_unshift($links, '<a href="' . esc_url(admin_url('options-general.php?page=randevu-embed')) . '">' . esc_html__('Settings', 'randevu-embed') . '</a>');
    return $links;
}
add_filter('plugin_action_links_' . plugin_basename(__FILE__), 'randevu_embed_action_links');
