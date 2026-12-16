<?php

use Symfony\Component\Dotenv\Dotenv;

require dirname(__DIR__).'/vendor/autoload.php';

if (method_exists(Dotenv::class, 'bootEnv')) {
    (new Dotenv())->bootEnv(dirname(__DIR__).'/.env');
}

if ($_SERVER['APP_DEBUG']) {
    umask(0000);
}

/**
 * Rebuilds the test database schema from the migrations, so that tests
 * run against the real schema. Refuses to run outside the "test" environment.
 */
(static function (): void {
    $appEnv = $_SERVER['APP_ENV'] ?? null;
    if ('test' !== $appEnv) {
        fwrite(STDERR, sprintf("Refus de recréer le schéma : environnement \"%s\", \"test\" attendu.\n", (string) $appEnv));
        exit(1);
    }

    $console = dirname(__DIR__).'/bin/console';
    $commands = [
        ['doctrine:schema:drop', '--full-database', '--force'],
        ['doctrine:migrations:migrate', '--no-interaction', '--allow-no-migration'],
    ];

    foreach ($commands as $arguments) {
        $command = array_merge([PHP_BINARY, $console], $arguments, ['--env=test', '--no-ansi']);
        $process = proc_open(
            $command,
            [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']],
            $pipes,
            dirname(__DIR__),
        );
        if (!is_resource($process)) {
            fwrite(STDERR, sprintf("Impossible de lancer la commande %s.\n", $arguments[0]));
            exit(1);
        }

        fclose($pipes[0]);
        $output = stream_get_contents($pipes[1]).stream_get_contents($pipes[2]);
        fclose($pipes[1]);
        fclose($pipes[2]);
        $exitCode = proc_close($process);

        if (0 !== $exitCode) {
            fwrite(STDERR, sprintf("La commande %s a échoué (code %d) :\n%s\n", $arguments[0], $exitCode, $output));
            exit(1);
        }
    }
})();
