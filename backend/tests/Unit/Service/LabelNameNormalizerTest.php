<?php

declare(strict_types=1);

namespace App\Tests\Unit\Service;

use App\Service\LabelNameNormalizer;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/** Règle de nom et de clé d'étiquette (CA135, CA137, M3, M12). */
final class LabelNameNormalizerTest extends TestCase
{
    private LabelNameNormalizer $normalizer;

    protected function setUp(): void
    {
        $this->normalizer = new LabelNameNormalizer();
    }

    /** @return iterable<string, array{string, string}> */
    public static function displayCases(): iterable
    {
        yield 'espaces aux extrémités' => ['  Travail  ', 'Travail'];
        yield 'espaces internes réduits' => ['Rendez   vous', 'Rendez vous'];
        yield 'espaces insécables' => ["\u{00A0}Rendez\u{00A0}\u{2003}vous\u{00A0}", 'Rendez vous'];
        yield 'NFD devient NFC' => ["Cafe\u{0301}", "Caf\u{00E9}"];
        yield 'casse conservée' => ['Été ☀️', 'Été ☀️'];
        yield 'HTML conservé' => ['<b>x</b>', '<b>x</b>'];
        yield 'que des espaces' => ['   ', ''];
        yield 'tabulation conservée (refusée ensuite)' => ["\tTravail", "\tTravail"];
    }

    #[DataProvider('displayCases')]
    public function testDisplay(string $input, string $expected): void
    {
        self::assertSame($expected, $this->normalizer->display($input));
    }

    /** @return iterable<string, array{string, string}> */
    public static function keyCases(): iterable
    {
        yield 'casse' => ['TRAVAIL', 'travail'];
        yield 'accent' => ['Café', 'cafe'];
        yield 'majuscules et accent' => ['CAFÉ', 'cafe'];
        yield 'sans accent' => ['cafe', 'cafe'];
        yield 'eszett' => ['Straße', 'strasse'];
        yield 'Été' => ['Été', 'ete'];
        yield 'sélecteur de variante ignoré (Mn)' => ['Été ☀️', 'ete ☀'];
    }

    #[DataProvider('keyCases')]
    public function testKey(string $input, string $expected): void
    {
        self::assertSame($expected, $this->normalizer->key($input));
    }

    public function testAnOversizedNameIsReturnedUntouched(): void
    {
        $name = '  '.str_repeat('a', 1000).'  ';

        self::assertSame($name, $this->normalizer->display($name));
        self::assertSame('a', $this->normalizer->display('  a  '));
    }

    public function testCafeVariantsShareTheSameKey(): void
    {
        $keys = array_map($this->normalizer->key(...), ['Café', 'CAFE', 'café', "Cafe\u{0301}"]);

        self::assertCount(1, array_unique($keys));
    }

    public function testDifferentNamesKeepDifferentKeys(): void
    {
        self::assertNotSame($this->normalizer->key('Travail'), $this->normalizer->key('Maison'));
    }

    public function testNameOfCombiningMarksOnlyDoesNotGetAnEmptyKey(): void
    {
        self::assertNotSame('', $this->normalizer->key("\u{0301}"));
    }
}
