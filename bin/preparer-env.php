<?php

declare(strict_types=1);

/*
 * Crée les fichiers de configuration locaux avec des mots de passe aléatoires.
 * À lancer une seule fois, par la personne : php bin/preparer-env.php
 *
 * N'affiche aucun mot de passe et n'écrase jamais un fichier existant.
 */

$root = dirname(__DIR__);
$secret = static fn (int $bytes = 24): string => bin2hex(random_bytes($bytes));

$app = $secret();
$test = $secret();
$url = 'mysql://%s:%s@127.0.0.1:3307/pilote?serverVersion=8.4.13&charset=utf8mb4';

$files = [
    '.env.docker.local' => [
        'MYSQL_ROOT_PASSWORD' => $secret(),
        'APP_DB_PASSWORD' => $app,
        'TEST_DB_PASSWORD' => $test,
    ],
    '.env.local' => [
        'APP_SECRET' => $secret(),
        'DATABASE_URL' => sprintf($url, 'pilote', $app),
    ],
    // Doctrine ajoute le suffixe _test au nom de la base.
    '.env.test.local' => [
        'APP_SECRET' => $secret(),
        'DATABASE_URL' => sprintf($url, 'pilote_test', $test),
    ],
];

// Les mots de passe vont ensemble : créer une partie des fichiers les rendrait incohérents.
$existing = array_filter(array_keys($files), static fn (string $f): bool => file_exists("$root/$f"));
if ([] !== $existing) {
    fwrite(\STDERR, 'Rien n\'a été modifié, ces fichiers existent déjà : '.implode(', ', $existing)."\n");
    exit(1);
}

// Fichiers lisibles par le seul propriétaire (sans effet sous Windows).
umask(0077);

foreach ($files as $name => $vars) {
    $content = '';
    foreach ($vars as $key => $value) {
        $content .= "$key=\"$value\"\n";
    }
    if (false === file_put_contents("$root/$name", $content, \LOCK_EX)) {
        fwrite(\STDERR, "Impossible d'écrire $name\n");
        exit(1);
    }
    chmod("$root/$name", 0600);
    echo "Créé : $name\n";
}

echo "Terminé. Ne partagez pas ces fichiers.\n";
