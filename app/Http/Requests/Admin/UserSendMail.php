<?php

namespace App\Http\Requests\Admin;

use Illuminate\Foundation\Http\FormRequest;

class UserSendMail extends FormRequest
{
    /**
     * Get the validation rules that apply to the request.
     *
     * @return array
     */
    public function rules()
    {
        return [
            'scope' => 'required|in:all,filtered,selected',
            'filter' => 'required_if:scope,filtered|array|min:1',
            'filter.*.id' => 'required|string',
            'filter.*.value' => 'present',
            'user_ids' => 'required_if:scope,selected|array|min:1|max:500',
            'user_ids.*' => 'integer|min:1|distinct',
            'preview' => 'sometimes|boolean',
            'recipient_signature' => [$this->boolean('preview') ? 'prohibited' : 'required', 'regex:/^[a-f0-9]{64}$/D'],
            'subject' => $this->boolean('preview') ? 'prohibited' : 'required|string',
            'content' => $this->boolean('preview') ? 'prohibited' : 'required|string',
        ];
    }

    public function messages()
    {
        return [
            'subject.required' => '主题不能为空',
            'content.required' => '发送内容不能为空'
        ];
    }
}
