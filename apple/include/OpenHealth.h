#pragma once
#include <stddef.h>
#include <stdint.h>

typedef struct OHIndex OHIndex;
OHIndex *oh_index_new(void);
// Serialize access to each index. Input buffers are borrowed only during the call.
// The caller must release the UTF-8 JSON result with oh_string_free.
char *oh_execute(OHIndex *index, const char *request, const uint8_t *bytes, size_t length);
void oh_string_free(char *result);
void oh_index_free(OHIndex *index);

#include "OpenHealthImaging.h"
