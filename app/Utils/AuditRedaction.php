<?php

namespace App\Utils;

final class AuditRedaction
{
    public static function payload(array $data, string $action): array
    {
        foreach ($data as $key => $value) {
            $field = strtolower(preg_replace('/[^a-z0-9]/i', '', (string) $key));
            if (
                preg_match('/password|passwd|passphrase|token|secret|credential|privatekey|apikey|accesskey|signingkey|certificatekey|certkey|keycontent|authorization|cookie|webhookurl/', $field)
                || in_array($field, ['key', 'pwd', 'psk', 'uuid', 'signature', 'emailusername'], true)
                || str_starts_with($field, 'subscribetemplate')
                || (in_array($action, ['subscription_template.save', 'mail_template.save', 'user.sendMail', 'user.sendmail'], true)
                    && in_array($field, ['subject', 'content', 'body'], true))
                || ($action === 'gift_card.usages' && in_array($field, ['code', 'useremail'], true))
                || ($field === 'keyword' && in_array($action, ['coupon.fetch', 'ticket.fetch', 'gift_card.codes', 'gift_card.templates'], true))
                || ($field === 'config' && in_array(strtok($action, '.'), ['payment', 'plugin', 'theme'], true))
            ) {
                unset($data[$key]);
            } elseif (is_array($value)) {
                $data[$key] = self::payload($value, $action);
            }
        }

        return $data;
    }

    public static function uri(string $uri): string
    {
        return explode('?', $uri, 2)[0];
    }
}
