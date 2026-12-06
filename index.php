<?php
declare(strict_types=1);

/**
 * Moneycraft sign-in gate for PHP hosts (XAMPP, Laragon, MAMP, shared hosting).
 *
 * Credentials live in moneycraft.account.php next to this file. Until they are
 * changed from the shipped placeholder, this page shows setup instructions and
 * refuses to sign anyone in.
 *
 * When signed in, index.php serves index.html (the app). Apache is told by
 * .htaccess to route "/" here and to block direct requests for index.html.
 */

session_start([
    'cookie_httponly' => true,
    'cookie_samesite' => 'Lax',
    'use_strict_mode' => true,
]);

const MC_DEFAULT_USER = 'admin';
const MC_PLACEHOLDERS = ['', 'CHANGE-ME', 'change-me'];

/** @return array<string, mixed> */
function mc_config(): array
{
    $file = __DIR__ . '/moneycraft.account.php';
    if (!is_file($file)) {
        return [];
    }
    $config = require $file;
    return is_array($config) ? $config : [];
}

$config = mc_config();
$user = (string) ($config['user'] ?? MC_DEFAULT_USER);
$hash = (string) ($config['password_hash'] ?? '');
$plain = (string) ($config['password'] ?? '');
$title = (string) ($config['title'] ?? 'Moneycraft');
$configured = $hash !== '' || !in_array($plain, MC_PLACEHOLDERS, true);

// --- sign out -------------------------------------------------------------
if (isset($_GET['logout'])) {
    $_SESSION = [];
    if (ini_get('session.use_cookies')) {
        $params = session_get_cookie_params();
        setcookie(
            session_name(),
            '',
            time() - 42000,
            $params['path'],
            $params['domain'],
            (bool) $params['secure'],
            (bool) $params['httponly']
        );
    }
    session_destroy();
    header('Location: ' . mc_self());
    exit;
}

/** Path of this script without the query string, for redirects. */
function mc_self(): string
{
    $uri = (string) ($_SERVER['REQUEST_URI'] ?? '/');
    $path = strtok($uri, '?');
    return is_string($path) && $path !== '' ? $path : '/';
}

// --- sign in --------------------------------------------------------------
$error = '';
if ($_SERVER['REQUEST_METHOD'] === 'POST' && $configured) {
    $givenUser = trim((string) ($_POST['user'] ?? ''));
    $givenPass = (string) ($_POST['password'] ?? '');

    $userOk = hash_equals($user, $givenUser);
    $passOk = $hash !== '' ? password_verify($givenPass, $hash) : hash_equals($plain, $givenPass);

    if ($userOk && $passOk) {
        session_regenerate_id(true);
        $_SESSION['mc_user'] = $user;
        header('Location: ' . mc_self());
        exit;
    }

    usleep(350000); // slow down guessing a little
    $error = 'Wrong user ID or password.';
}

$signedIn = ($_SESSION['mc_user'] ?? null) === $user;

// --- signed in: serve the app --------------------------------------------
if ($signedIn) {
    $shell = __DIR__ . '/index.html';
    if (!is_file($shell)) {
        http_response_code(500);
        header('Content-Type: text/plain; charset=utf-8');
        echo "index.html is missing next to index.php.\n";
        exit;
    }
    header('Content-Type: text/html; charset=utf-8');
    header('Cache-Control: no-store');
    readfile($shell);
    exit;
}

// --- signed out: the form -------------------------------------------------
$safeTitle = htmlspecialchars($title, ENT_QUOTES, 'UTF-8');
$safeError = htmlspecialchars($error, ENT_QUOTES, 'UTF-8');
?>
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex" />
    <title>Sign in · <?= $safeTitle ?></title>
    <link rel="stylesheet" href="./app.css" />
    <style>
      .auth-shell { max-width: 440px; margin: 0 auto; padding: 70px 20px; }
      .auth-shell .brand { margin-bottom: 16px; }
      .auth-form { display: flex; flex-direction: column; gap: 12px; }
      .auth-hint { color: #8b93a3; font-size: 12px; margin: 0; }
      .auth-shell pre {
        margin: 0;
        padding: 10px;
        border: 1px solid #262b36;
        border-radius: 8px;
        background: #0f1115;
        font-size: 12px;
        overflow: auto;
      }
    </style>
  </head>
  <body>
    <div class="shell auth-shell">
      <div class="brand">
        <span class="dot" aria-hidden="true"></span>
        <h1><?= $safeTitle ?></h1>
      </div>

      <div class="card">
        <h2>Sign in</h2>

        <?php if ($safeError !== ''): ?>
          <div class="banner danger"><?= $safeError ?></div>
        <?php endif; ?>

        <?php if (!$configured): ?>
          <p class="muted">No credentials are set yet, so nobody can sign in.</p>
          <p class="muted">Edit <code>moneycraft.account.php</code> next to this file:</p>
          <pre>return [
    'user' =&gt; 'you',
    'password' =&gt; 'your-password',
];</pre>
          <p class="muted">
            Safer alternative: set <code>'password_hash'</code> to the output of
            <code>php -r "echo password_hash('secret', PASSWORD_DEFAULT);"</code>.
            <code>moneycraft.account.example.php</code> is the template you can rename into place.
          </p>
        <?php else: ?>
          <form method="post" class="auth-form">
            <label class="field">
              <span>User ID</span>
              <input name="user" autocomplete="username" required autofocus />
            </label>
            <label class="field">
              <span>Password</span>
              <input name="password" type="password" autocomplete="current-password" required />
            </label>
            <button class="btn primary" type="submit">Sign in</button>
          </form>
          <p class="auth-hint">
            Checked by PHP on this server. Your data stays in this browser or in your own MariaDB.
          </p>
        <?php endif; ?>
      </div>
    </div>
  </body>
</html>
