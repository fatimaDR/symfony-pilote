<?php

declare(strict_types=1);

namespace App\Service;

/**
 * Règle de nom d'étiquette, écrite en PHP et non déléguée à une collation MySQL (ADR 006) :
 * `display` donne le texte enregistré, `key` la clé d'unicité (casse et accents ignorés).
 */
final readonly class LabelNameNormalizer
{
    private const NORMALIZABLE_MAX_BYTES = 1000;

    /** NFC, suites d'espaces Unicode (\p{Zs}) réduites à une espace, espaces d'extrémité retirées. */
    public function display(string $name): string
    {
        // Nom démesuré : pas de normalisation coûteuse, le validateur le refuse (30 caractères au plus).
        if (\strlen($name) > self::NORMALIZABLE_MAX_BYTES) {
            return $name;
        }

        $nfc = \Normalizer::normalize($name, \Normalizer::FORM_C);
        if (false === $nfc) {
            $nfc = $name;
        }

        $collapsed = preg_replace('/\p{Zs}+/u', ' ', $nfc);

        // Seule l'espace est retirée : un contrôle (tabulation, saut de ligne) en bordure reste, donc refusé.
        return trim($collapsed ?? $nfc, ' ');
    }

    /** Pliage de casse, retrait des accents (\p{Mn} après NFD), puis NFC. « Café », « CAFE » : `cafe`. */
    public function key(string $display): string
    {
        $folded = mb_convert_case($display, \MB_CASE_FOLD);
        $decomposed = \Normalizer::normalize($folded, \Normalizer::FORM_D);
        $stripped = preg_replace('/\p{Mn}/u', '', false === $decomposed ? $folded : $decomposed);
        $key = \Normalizer::normalize($stripped ?? $folded, \Normalizer::FORM_C);

        // Un nom fait seulement de marques combinantes ne doit pas donner une clé vide commune à tous.
        if (false === $key || '' === $key) {
            return $folded;
        }

        return $key;
    }
}
