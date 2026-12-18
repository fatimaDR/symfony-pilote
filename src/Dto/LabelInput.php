<?php

declare(strict_types=1);

namespace App\Dto;

use App\Entity\Label;
use Symfony\Component\Validator\Constraints as Assert;
use Symfony\Component\Validator\Constraints\Length;

/**
 * Entrée de création et de renommage d'une étiquette. Le nom est déjà normalisé (NFC, espaces)
 * quand il arrive ici. Les 30 caractères visibles sont des graphèmes ; le second contrôle
 * borne les points de code à la taille de la colonne.
 */
final readonly class LabelInput
{
    public function __construct(
        #[Assert\Sequentially([
            new Assert\NotNull(message: 'Le nom est obligatoire.'),
            new Assert\Type(type: 'string', message: 'Le nom doit être une chaîne de caractères.'),
            new Assert\Regex(
                // Motif d'interdiction, sans ancre : `$` laisserait passer un saut de ligne final. Sont refusés :
                // contrôles, séparateurs de ligne et caractères de format (\p{Cf}) sauf U+200D et U+E0020 à U+E007F ;
                // un U+200D qui n'est pas entre deux emoji (le précédent peut porter U+FE0F ou un teint) ;
                // une étiquette U+E0020 à U+E007F qui ne suit ni U+1F3F4 ni une autre étiquette, ou qui n'est pas
                // terminée par U+E007F. Seulement des assertions de longueur fixe : pas de retour arrière coûteux.
                pattern: '/[\p{Cc}\p{Zl}\p{Zp}]'
                    .'|(?![\x{200D}\x{E0020}-\x{E007F}])\p{Cf}'
                    .'|(?<!\p{Extended_Pictographic})(?<!\p{Extended_Pictographic}[\x{FE0F}\x{1F3FB}-\x{1F3FF}])\x{200D}'
                    .'|\x{200D}(?!\p{Extended_Pictographic})'
                    .'|(?<![\x{1F3F4}\x{E0020}-\x{E007F}])[\x{E0020}-\x{E007F}]'
                    .'|[\x{E0020}-\x{E007E}](?![\x{E0020}-\x{E007F}])/u',
                match: false,
                message: 'Le nom ne doit pas contenir de retour à la ligne, de tabulation ni de caractère de contrôle ou invisible.',
            ),
            new Assert\NotBlank(message: 'Le nom ne doit pas être vide.', normalizer: 'trim'),
            new Assert\Regex(
                pattern: '/[^\p{Z}\p{C}\x{115F}\x{1160}\x{2800}\x{3164}\x{FFA0}\x{FE00}-\x{FE0F}]/u',
                message: 'Le nom ne doit pas être vide.',
            ),
            new Assert\Length(
                max: Label::NAME_MAX,
                countUnit: Length::COUNT_GRAPHEMES,
                maxMessage: 'Le nom ne doit pas dépasser 30 caractères.',
            ),
            new Assert\Length(
                max: 120,
                countUnit: Length::COUNT_CODEPOINTS,
                maxMessage: 'Le nom ne doit pas dépasser 30 caractères.',
            ),
        ])]
        public mixed $name = null,
    ) {
    }
}
